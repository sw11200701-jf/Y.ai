"""Suspend execution countdowns only while the run awaits human approval."""
import json
from contextvars import ContextVar
from datetime import datetime, timezone

from sqlalchemy import or_, select

from app.db import RunEventRecord
from app.errors import AppError


active_approval_wait = ContextVar("active_approval_wait", default=None)
WAIT_SECONDS = "approval_wait_seconds"


def account_for_approval_wait(session, context, run, resumed_at):
    events = session.scalars(select(RunEventRecord.payload).where(
        RunEventRecord.run_id == run["id"],
        RunEventRecord.tenant_id == context.tenant_id,
        RunEventRecord.workspace_id == context.workspace_id,
        or_(RunEventRecord.payload.contains('"run.paused"'),
            RunEventRecord.payload.contains('"run.resuming"')),
    ).order_by(RunEventRecord.sequence.desc()))
    for payload in events:
        event = json.loads(payload)
        if event["type"] == "run.resuming":
            break
        if (event["type"] == "run.paused" and event["status"] == "waiting_approval"
                and event["data"].get("reason") == "approval_required"):
            paused_at = datetime.fromisoformat(event["created_at"])
            elapsed = (datetime.fromisoformat(resumed_at) - paused_at).total_seconds()
            run[WAIT_SECONDS] = run.get(WAIT_SECONDS, 0) + max(0, elapsed)
            return
    raise AppError("CHECKPOINT_INCOMPATIBLE", "缺少原审批暂停记录，无法核算剩余执行时间", 409)


def adjust_deadlines(snapshot, total_wait):
    budget = snapshot.get("budget")
    if not budget:
        return snapshot
    increase = total_wait - budget.get(WAIT_SECONDS, 0)
    if increase <= 0:
        return snapshot
    budget["deadline_epoch"] += increase
    budget["deadline"] = datetime.fromtimestamp(budget["deadline_epoch"], timezone.utc).isoformat()
    budget[WAIT_SECONDS] = total_wait
    for frame in snapshot.get("frames", {}).values():
        for repeat in frame.get("repeats", {}).values():
            repeat["deadline"] += increase
    return snapshot
