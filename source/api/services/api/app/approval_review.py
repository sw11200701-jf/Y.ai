"""Project only explicitly shared approval inputs for designated reviewers."""
import json
import math
import re

from sqlalchemy import select

from app.db import RunEventRecord
from app.execution.models import ExecutionApproval
from app.execution.storage import SECRET_KEYS
from app.execution.trace import PRIVATE


def review_context(value):
    if not isinstance(value, dict):
        return None
    reason = value.get("reason")
    items = value.get("items")
    summary = {}
    if isinstance(reason, str) and 0 < len(reason.strip()) <= 2000:
        summary["reason"] = reason.strip()
    if isinstance(items, list) and 0 < len(items) <= 50:
        rows = []
        for item in items:
            if not isinstance(item, dict) or len(item) > 12:
                return None
            row = {}
            for key, cell in item.items():
                normalized = re.sub(r"[^a-z0-9]", "", key.lower())
                if normalized in PRIVATE or normalized in SECRET_KEYS:
                    continue
                if not 0 < len(key) <= 80 or not (
                    cell is None or isinstance(cell, (bool, int))
                    or isinstance(cell, str) and len(cell) <= 1000
                    or isinstance(cell, float) and math.isfinite(cell)
                ):
                    return None
                row[key] = cell
            if row:
                rows.append(row)
        if rows:
            summary["items"] = rows
    if summary and len(json.dumps(summary, ensure_ascii=False).encode("utf-8")) <= 16384:
        return summary
    return None


def add_review_context(session, context, items):
    if not items or "runs.approve" not in context.permissions:
        return items
    rows = session.scalars(select(ExecutionApproval).where(
        ExecutionApproval.id.in_([item["id"] for item in items])
    ))
    designated = {
        (row.run_id, row.node_key, row.execution_id): row.id
        for row in rows if context.operator_id in json.loads(row.approver_ids)
    }
    if not designated:
        return items
    events = session.scalars(select(RunEventRecord.payload).where(
        RunEventRecord.tenant_id == context.tenant_id,
        RunEventRecord.workspace_id == context.workspace_id,
        RunEventRecord.run_id.in_({key[0] for key in designated}),
        RunEventRecord.payload.contains('"approval_review"'),
    ).execution_options(yield_per=50))
    summaries = {}
    for payload in events:
        event = json.loads(payload)
        data = event["data"]
        if event["type"] != "node.started" or data.get("node_type") != "human_approval":
            continue
        approval_id = designated.get((event["run_id"], event["node_id"], data.get("execution_id")))
        if approval_id:
            summary = review_context(data.get("inputs", {}).get("approval_review"))
            if summary:
                summaries[approval_id] = summary
    return [
        {**item, "review_context": summaries[item["id"]]} if item["id"] in summaries else item
        for item in items
    ]
