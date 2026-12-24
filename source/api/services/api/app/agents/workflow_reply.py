"""Output policy for a single workflow LLM call. Never stored in model settings."""
from contextlib import contextmanager
from contextvars import ContextVar

from app.errors import AppError


TEXT_FAILURES = {
    "output_limit": "模型回复达到输出上限。请缩短任务或提高该节点的输出上限。",
    "empty_reply": "模型没有返回正文。请检查输入和模型设置。",
}
# None denotes calls outside a workflow LLM node, not an unguarded LLM.
_branches = ContextVar("workflow_reply_branches", default=None)


def _references(value):
    if isinstance(value, dict):
        if isinstance(value.get("$ref"), str):
            yield value["$ref"]
        for item in value.values():
            yield from _references(item)
    elif isinstance(value, list):
        for item in value:
            yield from _references(item)


@contextmanager
def workflow_reply(workflow, node):
    """Keep explicit incomplete-result branches in existing graphs authoritative."""
    fields = {
        "nodes." + node.id + ".completion_truncated": "length",
        "nodes." + node.id + ".finish_reason": "finish",
    }
    handles = frozenset(fields[ref] for other in workflow.nodes if other.type == "if_else"
                        for ref in _references(other.inputs) if ref in fields)
    token = _branches.set(handles)
    try:
        yield
    finally:
        _branches.reset(token)


def prepare_reply(config, payload, *, tools, document_policy):
    """Bounded, tool-free steps use direct answers on supported official models."""
    handles = _branches.get()
    if handles is None or tools or document_policy is not None:
        return None
    if (not config.capabilities.get("reasoning_profile") and payload["max_tokens"] <= 4096
            and config.base_url.rstrip("/") in {"https://api.deepseek.com", "https://api.deepseek.com/v1"}
            and config.model in {"deepseek-flash", "deepseek-v4-pro"}):
        # Same official Chat Completions control used for direct document tasks.
        payload.setdefault("thinking", {"type": "disabled"})
    return handles


def validate_text_reply(handles, text, finish):
    if handles is None or "finish" in handles:
        return
    if finish == "length":
        if "length" in handles:
            return
        reason = "output_limit"
    elif not text.strip().strip("\ufeff").strip():
        reason = "empty_reply"
    else:
        return
    # Raise while the transport still holds the completed HTTP receipt. Never
    # resubmit an issued call or include the response text in an error.
    raise AppError("OUTPUT_SCHEMA_MISMATCH", TEXT_FAILURES[reason], 422, {"reason": reason})
