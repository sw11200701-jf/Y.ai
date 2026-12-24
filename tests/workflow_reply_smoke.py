"""Offline transport/receipt regression for bounded workflow text nodes."""
import asyncio
from contextlib import nullcontext
from dataclasses import replace
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace as Item
from unittest.mock import AsyncMock

if __name__ != "__main__":
    raise ImportError("Run in an isolated process")

tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.pop("DATABASE_URL", None)
os.environ["FINANCE_DATA_DIR"] = tmp.name
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "source/api/services/api"))

from app.agents.model_adapter import ModelConfig, OpenAICompatibleAdapter, _ReceivedModelResponse
from app.agents.workflow_reply import workflow_reply, TEXT_FAILURES
from app.execution.effects import observe_complete_model_response, ObservedModelFailure

cfg = ModelConfig("https://api.deepseek.com/v1", "deepseek-flash", max_output_tokens=8192)
node = Item(type="llm", id="expert", inputs={})
prompt = [{"role": "user", "content": "摘要"}]


async def turn(config=cfg, text="有效意见", finish="stop", limit=4096, ref=None, expected=None,
               direct=True, workflow=True):
    phase = Item(nodes=[node, Item(type="if_else", inputs={
        "conditions": [{"left": {"$ref": ref, "optional": True}, "operator": "ne", "right": True}]
    } if ref else {})])
    model = OpenAICompatibleAdapter(config)
    model._request = AsyncMock(return_value=_ReceivedModelResponse(
        {"choices": [{"message": {"content": text, "reasoning_content": "do-not-project"},
                      "finish_reason": finish}]}, observe_complete_model_response()))
    with workflow_reply(phase, node) if workflow else nullcontext():
        await asyncio.sleep(0)
        try:
            response = await model.chat(prompt, parameters={"max_tokens": limit}, context_budget=16384)
        except ObservedModelFailure as error:
            assert expected and error.code == "OUTPUT_SCHEMA_MISMATCH"
            assert error.message == TEXT_FAILURES[expected] and "do-not-project" not in str(error.as_dict())
            assert error.details["reason"] == expected and error.details["automatic_retry"] is False
            assert error.details["response_received"] is True
        else:
            assert expected is None, (expected, finish)
            assert response["text"] == (text or "") and response["completion_truncated"] == (finish == "length")
    model._request.assert_awaited_once()
    sent = model._request.await_args.args[0]
    assert sent["max_tokens"] == limit and sent.get("thinking") == ({"type": "disabled"} if direct else None)


async def main():
    profile = dict(profile_id="deepseek_public_reasoning_v1", model_id=cfg.model,
                   model_revision="explicit.v1", transport="json", request_control="thinking_type",
                   mode="provider_default")
    await asyncio.gather(
        turn(), turn(text="", finish="length", expected="output_limit"),
        turn(text="部分内容", finish="length", expected="output_limit"),
        turn(text=" \n\ufeff", expected="empty_reply"),
        turn(text=None, finish="length", ref="nodes.expert.completion_truncated"),
        turn(text="半句", finish="length", ref="nodes.expert.finish_reason"),
        turn(text="", finish="length", ref="nodes.other.completion_truncated", expected="output_limit"),
        turn(text="", workflow=False, direct=False), turn(limit=6000, direct=False),
        turn(replace(cfg, base_url="https://elsewhere.example/v1"), direct=False),
        turn(replace(cfg, model="other"), direct=False),
        turn(replace(cfg, capabilities={**cfg.capabilities, "reasoning_profile": profile}), direct=False),
    )
    print("WORKFLOW_REPLY_OK 12 cases, no network, one request per case")


asyncio.run(main())
tmp.cleanup()
