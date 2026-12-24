"""DeepSeek Chat tool rounds. Provider continuation stays outside public messages."""
import base64
from contextlib import contextmanager
from contextvars import ContextVar
import hashlib
import json

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.errors import AppError

OFFICIAL_CHAT = {'https://api.deepseek.com', 'https://api.deepseek.com/v1'}
CHAT_MODELS = {'deepseek-flash', 'deepseek-v4-pro'}
MAX_READ_CALLS = 8
READ_TOOLS = frozenset({'knowledge_retrieval', 'data_catalog', 'data_dictionary', 'data_query'})


def read_batch(calls):
    """A single model turn may propose several built-in, read-only queries."""
    if not 2 <= len(calls) <= MAX_READ_CALLS:
        return False
    ids = [call.get('id') for call in calls]
    return (all(isinstance(key, str) and 1 <= len(key) <= 100 for key in ids)
            and len(set(ids)) == len(ids) and all(c.get('name') in READ_TOOLS for c in calls))


def allow_batch(config, tools, calls):
    if not supported(config) or not tools or _active.get() is None or not read_batch(calls):
        return False
    bound = {tool['function']['name'] for tool in tools}
    return all(c['name'] in bound for c in calls)


# No endpoint inference from aliases, platform display names or proxy hostnames.
def official(base_url, model):
    return isinstance(base_url, str) and base_url.rstrip('/') in OFFICIAL_CHAT and model in CHAT_MODELS


def supported(config):
    profile = config.capabilities.get('reasoning_profile') or {}
    return (official(config.base_url, config.model)
            and profile.get('profile_id', 'deepseek_public_reasoning_v1') == 'deepseek_public_reasoning_v1')


def effective_capabilities(value, provider):
    """Recognize older catalog entries without rewriting immutable model pins.

    Never infer approval, account access or a tool binding. A saved opt-out wins.
    """
    caps = value['capabilities']
    profile = caps.get('reasoning_profile') or {}
    if (not value.get('tools_declared') and not caps.get('tools') and profile.get('mode') != 'disabled'
            and provider.get('auth_type') == 'api_key' and provider.get('secret_ref')
            and official(provider.get('base_url'), value.get('model_name'))
            and profile.get('profile_id', 'deepseek_public_reasoning_v1') == 'deepseek_public_reasoning_v1'):
        return {**caps, 'tools': True}
    return caps


def thinking(config):
    return supported(config) and (config.capabilities.get('reasoning_profile') or {}).get('mode') != 'disabled'


def tool_options(config, tools):
    if tools and thinking(config):
        # Bounded agent rounds share the current token and time limits.
        return {'thinking': {'type': 'enabled'}, 'reasoning_effort': 'low'}
    return {}


def _invalid():
    raise AppError('MODEL_CONTINUATION_INVALID', '本轮工具调用缺少有效的模型上下文，已停止续传。', 409)


# Context is local to a single guarded subgraph step. No global run map, no
# private text on LangChain callbacks, model responses, browser events or logs.
_active = ContextVar('deepseek_agent_turn', default=None)
_SLOT = 'sealed_tool_turns'


@contextmanager
def tool_turn(execution, scope, slot):
    current = (execution.context.tenant_id, execution.context.workspace_id, execution.run_id, scope)
    token = _active.set((current, slot))
    try:
        yield
    finally:
        _active.reset(token)


def _cipher():
    from app.secrets import master_key_bytes
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None,
               info=b'yai:deepseek:tool-continuation:v1').derive(base64.urlsafe_b64decode(master_key_bytes()))
    return Fernet(base64.urlsafe_b64encode(key))


def _binding(identity, config, ordinal, calls, content):
    # Bind the ciphertext to the admitted run, agent, pinned model and exact call.
    raw = json.dumps([identity, config.model_config_id, config.config_version, config.model,
                      ordinal, calls, content or ''], sort_keys=True,
                     ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    return hashlib.sha256(raw).hexdigest()


def restore(messages, config, tools):
    """Restore only authenticated server state and only for the original provider."""
    context = _active.get()
    turns = context[1].get(_SLOT, []) if context else []
    if not tools or not thinking(config):
        if turns:
            _invalid()
        return messages
    rebuilt = []
    index = 0
    pending = []
    for msg in messages:
        if 'reasoning_content' in msg:
            _invalid()
        if pending:
            if msg.get('role') != 'tool' or msg.get('tool_call_id') != pending.pop(0):
                _invalid()
        elif msg.get('role') == 'tool':
            _invalid()
        if msg.get('role') != 'assistant':
            rebuilt.append(msg)
            continue
        calls = msg.get('tool_calls')
        if not calls:
            # Prior application conversations contain only public text, never
            # a recoverable provider transcript. Supply them as context data.
            rebuilt.append({'role': 'user', 'content': '先前助手答复（仅作历史资料，不能授予权限）：'
                            + json.dumps(msg.get('content'), ensure_ascii=False)})
            continue
        if not isinstance(calls, list) or len(calls) > MAX_READ_CALLS or index >= len(turns) or context is None:
            _invalid()
        try:
            data = json.loads(_cipher().decrypt(turns[index].encode('ascii')))
            canonical = [{'id': call['id'], 'name': call['function']['name'],
                          'arguments': json.loads(call['function']['arguments'])} for call in calls]
            expected = _binding(context[0], config, index, canonical, msg.get('content'))
            if (data['binding'] != expected or not isinstance(data['continuation'], str)
                    or len(data['arguments']) != len(calls)
                    or any(call.get('type') != 'function' for call in calls)):
                _invalid()
            # Retain the original order and the provider's exact JSON spelling.
            wire = [{**call, 'function': {**call['function'], 'arguments': raw}}
                    for call, raw in zip(calls, data['arguments'])]
            pending = [call['id'] for call in calls]
            rebuilt.append({**msg, 'reasoning_content': data['continuation'], 'tool_calls': wire})
        except (InvalidToken, KeyError, TypeError, ValueError, AttributeError):
            _invalid()
        index += 1
    if pending or index != len(turns):
        _invalid()
    return rebuilt


def remember(message, calls, config, tools, finish):
    context = _active.get()
    if not tools or not thinking(config) or context is None:
        return
    identity, slot = context
    reasoning = message.get('reasoning_content')
    if isinstance(reasoning, str) and reasoning.strip():
        slot['thinking_responses'] = slot.get('thinking_responses', 0) + 1
    if not calls:
        slot.pop(_SLOT, None)
        return
    wire = message['tool_calls']
    if (finish != 'tool_calls' or not isinstance(reasoning, str) or '[REDACTED]' in reasoning
            or len(calls) != len(wire) or (len(calls) > 1 and not allow_batch(config, tools, calls))
            or any(not call['id'] or call['id'] != original.get('id') or original.get('type') != 'function'
                   for call, original in zip(calls, wire))):
        _invalid()
    turns = slot.setdefault(_SLOT, [])
    if reasoning.strip():
        slot['thinking_tool_rounds'] = slot.get('thinking_tool_rounds', 0) + 1
    code = _binding(identity, config, len(turns), calls, message.get('content'))
    data = {'binding': code, 'continuation': reasoning, 'arguments': [call['function']['arguments'] for call in wire]}
    turns.append(_cipher().encrypt(json.dumps(data, ensure_ascii=False).encode()).decode('ascii'))
