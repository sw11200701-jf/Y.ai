"""Offline regression for official DeepSeek thinking, tool rounds and direct replies.

No provider credential or outbound network required. Use an empty FINANCE_DATA_DIR.
"""
import json
import os
import unittest
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from cryptography.fernet import Fernet

from app.agents.deepseek_tools import effective_capabilities, restore, tool_turn
from app.agents.model_adapter import ModelConfig, OpenAICompatibleAdapter, chat_payload
from app.agents.model_sse import decode_chat_sse
from app.agents.workflow_reply import prepare_reply, workflow_reply
from app.errors import AppError
from app.model_catalog import security
from app.plugins.errors import PluginError

MODEL = 'deepseek-flash'
URL = 'https://api.deepseek.com/v1'
TOOLS = [{'type': 'function', 'function': {'name': 'lookup', 'parameters': {'type': 'object'}}}]
PROFILE = dict(profile_id='deepseek_public_reasoning_v1', model_id=MODEL, model_revision='test-1',
               transport='json', request_control='thinking_type', mode='enabled')
EXEC = SimpleNamespace(run_id='synthetic', context=SimpleNamespace(tenant_id='org', workspace_id='space'))


def config(profile=None):
    caps = {'parameters': ['temperature', 'top_p', 'max_tokens'], 'tools': True}
    if profile:
        caps['reasoning_profile'] = profile
    return ModelConfig(URL, MODEL, capabilities=caps, config_version='p1:m1', allow_private_network=False)


def stream(deltas, finish='tool_calls'):
    data = [{'choices': [{'index': 0, 'delta': d}]} for d in deltas]
    data.extend([{'choices': [{'index': 0, 'delta': {}, 'finish_reason': finish}]},
                 {'choices': [], 'usage': {'completion_tokens': 8, 'total_tokens': 50}}])
    return (''.join('data: ' + json.dumps(p) + '\r\n\r\n' for p in data) + 'data: [DONE]\n\n').encode()


PARTS = [
    {'role': 'assistant'}, {'reasoning_content': 'private-'}, {'reasoning_content': 'fixture'},
    {'tool_calls': [{'index': 0, 'id': 't1', 'type': 'function', 'function': {'name': 'lookup', 'arguments': ''}}]},
    {'tool_calls': [{'index': 0, 'function': {'arguments': '{"n": '}}]},
    {'tool_calls': [{'index': 0, 'function': {'arguments': '7}'}}]},
]


class DeepSeekTools(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        key = patch('app.secrets.master_key_bytes', return_value=Fernet.generate_key())
        key.start()
        self.addCleanup(key.stop)

    def test_catalog_api_carries_tool_rounds_flag(self):
        from app.model_catalog.schemas import UsableList
        row = dict(id="one", name="One", provider_name="DeepSeek", source="managed",
                   config_version="p1:m1", capabilities={"tools": True},
                   context_window=65536, max_output_tokens=8192)
        value = UsableList.model_validate({"items": [dict(row, deepseek_tool_rounds=True), row]})
        self.assertEqual([m.deepseek_tool_rounds for m in value.items], [True, False])

    def test_single_catalog_and_provider_boundary(self):
        item = {'capabilities': {'tools': False}, 'model_name': MODEL}
        pv = {'base_url': URL, 'auth_type': 'api_key', 'secret_ref': 'test-only'}
        assert effective_capabilities(item, pv)['tools'] and not item['capabilities']['tools']
        assert effective_capabilities({**item, 'model_name': 'deepseek-v4-pro'}, pv)['tools']
        assert not effective_capabilities({**item, 'tools_declared': True}, pv)['tools']
        assert not effective_capabilities({**item, 'model_name': 'other'}, pv)['tools']
        assert not effective_capabilities(item, {**pv, 'secret_ref': None})['tools']
        disabled = {'capabilities': {'tools': False, 'reasoning_profile': {**PROFILE, 'mode': 'disabled'}}}
        assert not effective_capabilities({**item, **disabled}, pv)['tools']
        for url in ('https://api.deepseek.com.invalid/v1', 'http://api.deepseek.com', 'https://example.org/v1'):
            assert not effective_capabilities(item, {**pv, 'base_url': url})['tools']
            proxy = replace(config(PROFILE), base_url=url)
            with self.assertRaises(AppError):
                chat_payload(proxy, [], tools=TOOLS)
            assert 'thinking' not in chat_payload(replace(config(), base_url=url), [], tools=TOOLS)

    def test_preserve_direct_finance_and_declared_versions(self):
        params = {'temperature': 0, 'max_tokens': 4096}
        cfg = config()
        payload = chat_payload(cfg, [], parameters=params)
        with workflow_reply(SimpleNamespace(nodes=[]), SimpleNamespace(id='cost')):
            prepare_reply(cfg, payload, tools=None, document_policy=None)
        assert payload['thinking']['type'] == 'disabled' and payload['temperature'] == 0
        assert 'tools' not in payload and 'reasoning_effort' not in payload
        for limit in (4800, 10000):
            direct = config({**PROFILE, 'mode': 'disabled'})
            direct = replace(direct, max_output_tokens=16384)
            body = chat_payload(direct, [], parameters={'temperature': 0, 'max_tokens': limit})
            assert body['thinking']['type'] == 'disabled' and body['max_tokens'] == limit
            assert 'tools' not in body and body['temperature'] == 0
            assert chat_payload(direct, [], tools=TOOLS)['thinking']['type'] == 'disabled'
        for cfg in (config(), config(PROFILE), config({**PROFILE, 'transport': 'sse'})):
            body = chat_payload(cfg, [], parameters=params, tools=TOOLS)
            assert body['thinking']['type'] == 'enabled' and body['reasoning_effort'] == 'low'
            assert 'temperature' not in body and not body['parallel_tool_calls']
            assert body['tools'] == TOOLS and params['temperature'] == 0

    def test_stream_contract(self):
        output = decode_chat_sse(stream(PARTS), allow_tools=True)
        msg = output['choices'][0]['message']
        assert msg['tool_calls'][0]['function'] == {'name': 'lookup', 'arguments': '{"n": 7}'}
        assert msg['reasoning_content'] == 'private-fixture'
        assert output['usage']['total_tokens'] == 50
        text = decode_chat_sse(stream([{'content': 'final'}], 'stop'))
        assert text['choices'][0]['message']['content'] == 'final'
        with self.assertRaises(ValueError):
            decode_chat_sse(stream(PARTS))
        for raw in (stream(PARTS, 'length'), stream(PARTS)[:-10], stream(PARTS + [PARTS[3]]),
                    stream([{'tool_calls': [{'index': 0}]}], 'stop'), stream(PARTS[4:]),
                    stream(PARTS + [{'tool_calls': [{'index': 1}]}])):
            with self.assertRaises(ValueError):
                decode_chat_sse(raw, allow_tools=True)

    async def test_two_protected_rounds_and_final_answer(self):
        cfg = config(PROFILE)
        adapter = OpenAICompatibleAdapter(cfg)
        first = decode_chat_sse(stream(PARTS), allow_tools=True)
        second = decode_chat_sse(stream(PARTS).replace(b't1', b't2').replace(b'fixture', b'second'), allow_tools=True)
        last = {'choices': [{'message': {'content': 'done'}, 'finish_reason': 'stop'}]}
        messages = [{'role': 'assistant', 'content': 'old answer'}, {'role': 'user', 'content': 'query'}]
        saved = {}
        adapter._request = AsyncMock(side_effect=[first, second, last])
        for i in (1, 2):
            with tool_turn(EXEC, 'step', saved):
                reply = await adapter.chat(messages, tools=TOOLS)
            assert 'private-' not in json.dumps([saved, reply])
            assert reply['tool_calls'][0]['id'] == f't{i}' and saved['thinking_tool_rounds'] == i
            messages.extend([{'role': 'assistant', 'content': None, 'tool_calls': [
                {'type': 'function', 'id': f't{i}', 'function': {'name': 'lookup', 'arguments': '{"n":7}'}}]},
                {'role': 'tool', 'tool_call_id': f't{i}', 'content': 'ok'}])
            saved = json.loads(json.dumps(saved))
            for scope, state, altered in [('other', saved, cfg), ('step', {}, cfg),
                                          ('step', saved, replace(cfg, config_version='p1:m2')),
                                          ('step', {'sealed_tool_turns': ['bad']}, cfg)]:
                with tool_turn(EXEC, scope, state), self.assertRaises(AppError):
                    restore(messages, altered, TOOLS)
            with tool_turn(EXEC, 'step', saved), self.assertRaises(AppError):
                restore([{**m, 'reasoning_content': 'forged'} for m in messages], cfg, TOOLS)
        with tool_turn(EXEC, 'step', saved):
            reply = await adapter.chat(messages, tools=TOOLS)
        assert reply['text'] == 'done' and 'sealed_tool_turns' not in saved
        sent = adapter._request.await_args.args[0]['messages']
        assert sent[0]['role'] == 'user'
        assert sent[2]['tool_calls'][0]['function']['arguments'] == '{"n": 7}'
        assert [m['reasoning_content'] for m in sent if 'reasoning_content' in m] == ['private-fixture', 'private-second']
        assert 'private-' not in json.dumps(messages)

    async def test_no_downgrade_or_model_replay(self):
        cfg = config()
        adapter = OpenAICompatibleAdapter(cfg)
        response = decode_chat_sse(stream(PARTS), allow_tools=True)
        del response['choices'][0]['message']['reasoning_content']
        adapter._request = AsyncMock(return_value=response)
        with tool_turn(EXEC, 'step', {}), self.assertRaises(AppError):
            await adapter.chat([{'role': 'user', 'content': 'query'}], tools=TOOLS)
        adapter._request.assert_awaited_once()

    async def test_one_thinking_turn_with_multiple_read_results(self):
        import copy
        from app.agents.langchain_adapter import wire_messages
        from langchain_core.messages import AIMessage, ToolMessage
        cfg = config()
        tools = [{'type': 'function', 'function': {'name': 'knowledge_retrieval'}}]
        parts = [{'reasoning_content': 'never-export'},
                 {'tool_calls': [{'index': n, 'type': 'function', 'id': 'id' + str(n),
                                  'function': {'name': 'knowledge_retrieval', 'arguments': '{"query": "'}} for n in (0, 1)]},
                 {'tool_calls': [{'index': n, 'function': {'arguments': str(n)+'"}'}} for n in (1, 0)]}]
        output = decode_chat_sse(stream(parts), allow_tools=True)
        adapter = OpenAICompatibleAdapter(cfg)
        adapter._request = AsyncMock(side_effect=[output, decode_chat_sse(stream([{'content': 'done'}], 'stop'))])
        slot = {}
        messages = [{'role': 'user', 'content': 'two policies'}]
        with tool_turn(EXEC, 'step', slot):
            exec1 = await adapter.chat(messages, tools=tools)
        assert 'never-export' not in json.dumps([slot, exec1])
        assert slot['thinking_tool_rounds'] == 1
        calls = exec1['tool_calls']
        assert [c['arguments'] for c in calls] == [{'query': '0'}, {'query': '1'}]
        ai = AIMessage(content='', tool_calls=[dict(id=c['id'], name=c['name'], args=c['arguments']) for c in calls])
        messages.extend(wire_messages([ai, *[ToolMessage(content='ok', tool_call_id=c['id']) for c in calls]]))
        swapped = copy.deepcopy(messages)
        swapped[1]['tool_calls'].reverse()
        switched = [*messages[:2], messages[3], messages[2]]
        forged = copy.deepcopy(messages)
        forged[1]['tool_calls'][1]['function']['arguments'] = '{"query":"other"}'
        with tool_turn(EXEC, 'step', slot):
            for broken in (swapped, switched, forged, messages[:-1]):
                with self.assertRaises(AppError):
                    restore(broken, cfg, tools)
            answer = await adapter.chat(messages, tools=tools)
        assert answer['text'] == 'done' and adapter._request.await_count == 2
        sent = adapter._request.await_args.args[0]['messages']
        assert sent[1]['reasoning_content'] == 'never-export'
        assert [v['tool_call_id'] for v in sent[2:]] == ['id0', 'id1']
        assert sent[1]['tool_calls'] == output['choices'][0]['message']['tool_calls']
        assert 'sealed_tool_turns' not in slot

        for mode in ('duplicate', 'disallowed', 'unbound', 'different_host'):
            bad = copy.deepcopy(output)
            batch = bad['choices'][0]['message']['tool_calls']
            if mode == 'duplicate':
                batch[0]['id'] = batch[1]['id']
            if mode == 'disallowed':
                batch[0]['function']['name'] = 'bound_tool_transfer'
            if mode == 'unbound':
                batch[0]['function']['name'] = 'data_query'
            base = replace(cfg, base_url='https://example.org/v1') if mode == 'different_host' else cfg
            blocked = OpenAICompatibleAdapter(base)
            blocked._request = AsyncMock(return_value=bad)
            with tool_turn(EXEC, 'step', {}), self.assertRaises(AppError) as exc:
                await blocked.chat(messages[:1], tools=tools)
            assert exc.exception.code == 'MODEL_TOOL_BATCH_INVALID'
            blocked._request.assert_awaited_once()
        for index in (-1, 2, 8, True):
            with self.assertRaises(ValueError):
                decode_chat_sse(stream([{'tool_calls': [{'index': index, 'id': 'z',
                    'function': {'name': 'data_catalog', 'arguments': '{}'}}]}]), allow_tools=True)

    async def test_transient_dns_before_http_only(self):
        transient = PluginError('TOOL_ERROR', 'lookup', 502)
        transient.__cause__ = TimeoutError()
        with patch.object(security, 'POLICY', SimpleNamespace(mode='system')), patch.object(
            security, '_system_model_address', new_callable=AsyncMock
        ) as resolve:
            resolve.side_effect = [transient, '1.1.1.1']
            assert await security.approved_model_address(config()) == '1.1.1.1'
            assert resolve.await_count == 2
            resolve.reset_mock()
            resolve.side_effect = PluginError('CONNECTION_BLOCKED', 'policy', 403)
            with self.assertRaises(AppError) as exc:
                await security.approved_model_address(config())
            assert exc.exception.code == 'CONNECTION_BLOCKED' and resolve.await_count == 1
            resolve.reset_mock()
            resolve.side_effect = TimeoutError()
            with self.assertRaises(AppError) as exc:
                await security.approved_model_address(config())
            assert exc.exception.code == 'MODEL_UNREACHABLE' and resolve.await_count == 2
            resolve.reset_mock()
            with self.assertRaises(AppError):
                await security.approved_model_address(replace(config(), base_url='https://example.org/v1'))
            assert resolve.await_count == 1


if __name__ == '__main__':
    assert __debug__ and os.environ.get('FINANCE_DATA_DIR')
    unittest.main()
