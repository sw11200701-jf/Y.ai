"""Workspace event definitions and a durable, transactional workflow outbox."""
import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import json
import logging
from types import SimpleNamespace
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.context import get_context
from app.contracts import RunCreate
from app.db import Resource, SessionLocal, get_session, new_id, utc_now
from app.errors import AppError
from app.platform_api import _put, write_lock
from app.rbac import audit, require_permission
from app.runner.variables import check_schema, check_size, references


DEFINITION = "workflow_event"
PENDING = "workflow_event_pending"
DELIVERED = "workflow_event_receipt"
TRIGGER = "trigger"
EMIT = "event_emit"
router = APIRouter()
logger = logging.getLogger(__name__)


class EventField(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(pattern=r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
    type: Literal["string", "integer", "number", "boolean", "array", "object"]
    required: bool = True


class EventCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    fields: list[EventField] = Field(default_factory=list, max_length=32)


def workspace_rows(kind, context):
    return select(Resource).where(
        Resource.kind == kind, Resource.tenant_id == context.tenant_id,
        Resource.workspace_id == context.workspace_id,
    )


@router.get("/workflows/events", summary="读取工作流事件及字段")
def list_events(session=Depends(get_session), context=Depends(get_context)):
    require_permission(context, session, "page.ai")
    rows = session.scalars(workspace_rows(DEFINITION, context).order_by(Resource.created_at))
    return {"items": [json.loads(row.payload) for row in rows]}


@router.post("/workflows/events", status_code=201, summary="创建工作流事件")
def create_event(body: EventCreate, session=Depends(get_session), context=Depends(get_context)):
    write_lock(session)
    require_permission(context, session, "page.ai")
    if not body.name.strip() or len({item.name for item in body.fields}) != len(body.fields):
        raise AppError("EVENT_SCHEMA_INVALID", "事件名称不能为空，字段名不能重复", 422)
    identifier = new_id("event")
    value = {"id": identifier, "name": body.name.strip(),
             "fields": [field.model_dump() for field in body.fields]}
    _put(session, DEFINITION, identifier, value, context.tenant_id, context.workspace_id, context.operator_id)
    audit(session, context, "workflow_event.create", DEFINITION, identifier)
    session.commit()
    return value


@router.get("/workflows/events/deliveries/{identifier}", summary="查询事件发送与接收运行")
def delivery_status(identifier: str, session=Depends(get_session), context=Depends(get_context)):
    require_permission(context, session, "page.ai")
    row = authority_row(session, identifier)
    if (row is None or (row.owner_id, row.tenant_id, row.workspace_id)
            != (context.operator_id, context.tenant_id, context.workspace_id)):
        raise AppError("NOT_FOUND", "事件发送记录不存在", 404)
    value = json.loads(row.payload)
    return {key: value[key] for key in ("occurrence_id", "event_id", "scheduled_at", "source_run_id",
                                        "run_id", "error_code") if key in value} | {
        "status": "scheduled" if row.kind == PENDING else "failed" if value.get("failed") else "delivered",
    }


def event_definition(session, context, identifier):
    row = session.scalar(workspace_rows(DEFINITION, context).where(Resource.resource_id == identifier))
    if row is None:
        raise AppError("EVENT_NOT_FOUND", "请先创建此事件，再在节点内引用", 422)
    return json.loads(row.payload)


def event_schema(event):
    return {
        "type": "object", "additionalProperties": False,
        "properties": {field["name"]: {"type": field["type"]} for field in event["fields"]},
        "required": [field["name"] for field in event["fields"] if field["required"]],
    }


def event_nodes(graph):
    for node in graph.get("nodes", []):
        if node["type"] in {TRIGGER, EMIT}:
            yield node
        if node["type"] in {"loop", "iteration"}:
            yield from event_nodes(node.get("config", {}).get("body", {}))


def trigger_id(graph):
    return next((node.get("config", {}).get("event_id") for node in graph.get("nodes", [])
                 if node["type"] == TRIGGER), None)


def receivers(session, context, identifier, *, published, exclude=None, check_access=True):
    from app.asset_archive import live_asset
    from app.asset_publication import state
    from app.resource_policy import require_execute

    for row in session.scalars(workspace_rows("workflow", context).where(live_asset("workflow"))):
        if row.resource_id == exclude:
            continue
        release = state(session, row) if published else None
        if published and (not release or release.get("linked_agent_id")):
            continue
        graph = release["workflow"] if release else json.loads(row.payload)
        if trigger_id(graph) != identifier:
            continue
        if check_access and (published or row.owner_id != context.operator_id):
            try:
                require_execute(session, context, "workflow", row.resource_id)
            except AppError as exc:
                if exc.status_code in (403, 404):
                    continue
                raise
        yield row.resource_id


def scheduled_time(config, now):
    mode = config.get("schedule")
    if mode == "immediate":
        return now
    if mode == "delay":
        seconds = config.get("delay_seconds")
        if type(seconds) is int and 1 <= seconds <= 31_536_000:
            return now + timedelta(seconds=seconds)
    if mode == "at":
        try:
            target = datetime.fromisoformat(config["scheduled_at"])
            if target.utcoffset() is not None:
                return target.astimezone(timezone.utc)
        except (KeyError, TypeError, ValueError, OverflowError):
            pass
    raise AppError("EVENT_TIME_INVALID", "请选择立即、有效的延迟秒数或带时区的指定时间", 422)


def validate_bindings(session, context, graph, *, published=False):
    entry = trigger_id(graph)
    for node in event_nodes(graph):
        config = node.get("config", {})
        identifier = config.get("event_id")
        event = event_definition(session, context, identifier)
        if node["type"] == TRIGGER:
            if any(receivers(session, context, identifier, published=published, exclude=graph.get("id"), check_access=False)):
                raise AppError("EVENT_RECEIVER_AMBIGUOUS", "该事件已有对应触发流程", 422, {"node_id": node["id"]})
            continue
        scheduled_time(config, datetime.now(timezone.utc))
        if identifier == entry:
            raise AppError("EVENT_CYCLE", "触发流程不能再次发出自己的入口事件", 422, {"node_id": node["id"]})
        payload = node.get("inputs", {}).get("payload")
        schema = event_schema(event)
        if (not isinstance(payload, dict) or set(schema["required"]) - payload.keys()
                or payload.keys() - schema["properties"].keys()):
            raise AppError("EVENT_FIELDS_INVALID", "请映射事件必填字段，并移除未定义字段", 422, {"node_id": node["id"]})
        for key, value in payload.items():
            if not list(references(value)):
                check_schema(value, schema["properties"][key], "事件字段 " + key)
        matches = list(receivers(session, context, identifier, published=published, exclude=graph.get("id")))
        if len(matches) != 1:
            raise AppError("EVENT_RECEIVER_REQUIRED", "请先保存对应触发流程，发布发送方前须先发布触发流程", 422,
                           {"node_id": node["id"], "event_id": identifier})


def enqueue_event(execution, node, values, run):
    session, context = execution.session, execution.context
    if context.principal_type != "human":
        raise AppError("EVENT_ACTOR_UNSUPPORTED", "事件发送目前仅支持工作空间用户运行", 403)
    identifier = node.config["event_id"]
    ancestry = (run.get("workflow_event") or {}).get("chain", [])
    if identifier in ancestry or len(ancestry) >= 16:
        raise AppError("EVENT_CYCLE", "事件已经出现在本次触发链中，或达到链长上限", 422)
    event = event_definition(session, context, identifier)
    payload = values["payload"]
    check_schema(payload, event_schema(event), "事件字段")
    check_size(payload, 32768, "事件字段")
    write_lock(session)
    matches = list(receivers(session, context, identifier, published=True))
    if len(matches) != 1:
        raise AppError("EVENT_RECEIVER_REQUIRED", "事件没有唯一已发布且可执行的触发流程", 409)
    now = datetime.now(timezone.utc)
    due = scheduled_time(node.config, now)
    if node.config["schedule"] == "at" and due < now:
        raise AppError("EVENT_TIME_PAST", "指定的事件触发时间已经过去", 422)
    key = "event_delivery_" + hashlib.sha256(f"{run['id']}:{execution.execution_id}".encode()).hexdigest()
    result = {"event_id": identifier, "occurrence_id": key, "scheduled_at": due.isoformat()}
    row = _put(session, PENDING, key, {
        **result, "payload": payload, "source_run_id": run["id"], "target_workflow_id": matches[0],
        "chain": [*ancestry, identifier],
    }, context.tenant_id, context.workspace_id, context.operator_id)
    row.updated_at = due.isoformat()
    return result


def event_actor(session, row):
    from app.auth import context_for
    from app.auth_models import User

    user = session.get(User, row.owner_id, populate_existing=True)
    if (user is None or not user.active or user.must_change_password
            or (user.tenant_id, user.workspace_id) != (row.tenant_id, row.workspace_id)):
        raise AppError("EVENT_ACTOR_REVOKED", "事件发起账号已失去执行权限", 403)
    return context_for(user, SimpleNamespace(id=row.resource_id), session).model_copy(update={"event_authority": True})


def authority_row(session, identifier):
    return session.scalar(select(Resource).where(
        Resource.resource_id == identifier, Resource.kind.in_((PENDING, DELIVERED)),
    ).execution_options(populate_existing=True))


def validate_actor(session, context):
    from app.auth_models import User

    row = authority_row(session, context.session_id)
    if (row is None or (row.owner_id, row.tenant_id, row.workspace_id)
            != (context.operator_id, context.tenant_id, context.workspace_id)
            or context.actor_id != row.owner_id or json.loads(row.payload).get("failed")):
        raise AppError("EVENT_ACTOR_REVOKED", "事件运行授权已失效", 403)
    current = event_actor(session, row)
    for field in ("role", "role_id", "permissions", "must_change_password", "allowed_entities"):
        setattr(context, field, getattr(current, field))
    return session.get(User, row.owner_id)


def recover_actor(session, identifier, run_id):
    row = authority_row(session, identifier)
    if row is None or row.kind != DELIVERED or json.loads(row.payload).get("run_id") != run_id:
        raise AppError("EVENT_ACTOR_REVOKED", "缺少有效的事件运行授权", 403)
    return event_actor(session, row)


async def deliver(scheduler, identifier):
    async with scheduler.admission_lock:
        if not scheduler.accepting or scheduler.queue.full():
            return
        with SessionLocal() as session:
            write_lock(session)
            row = authority_row(session, identifier)
            if row is None or row.kind != PENDING or row.updated_at > utc_now():
                return
            value = json.loads(row.payload)
            try:
                with session.begin_nested():
                    context = event_actor(session, row)
                    from app.execution.trace import authorize_view
                    authorize_view(session, context, value["source_run_id"])
                    matches = list(receivers(session, context, value["event_id"], published=True))
                    if matches != [value["target_workflow_id"]]:
                        raise AppError("EVENT_RECEIVER_CHANGED", "原事件接收流程已停用或失去执行权限", 409)
                    metadata = {key: item for key, item in value.items() if key != "payload"}
                    run = await scheduler._submit(
                        RunCreate(workflow_id=matches[0], inputs=value["payload"]), context, session,
                        prepared_message={"type": "text", "text": "", "attachment_ids": [], "attachments": [],
                                          "inputs": value["payload"], "source_refs": [], "capabilities": {}},
                        event_metadata=metadata, commit=False, enqueue=False,
                    )
                    value["run_id"] = run["id"]
            except AppError as exc:
                if exc.code in {"QUEUE_FULL", "SERVICE_UNAVAILABLE"}:
                    return
                value.update(failed=True, error_code=exc.code)
            value.pop("payload", None)
            row.kind = DELIVERED
            row.updated_at = utc_now()
            row.payload = json.dumps(value, ensure_ascii=False)
            session.commit()
            if "run_id" in value:
                scheduler.enqueue_committed(value["run_id"], context)


async def dispatch_loop(scheduler):
    while scheduler.accepting:
        try:
            with SessionLocal() as session:
                ready = list(session.scalars(select(Resource.resource_id).where(
                    Resource.kind == PENDING, Resource.updated_at <= utc_now(),
                ).order_by(Resource.updated_at, Resource.id).limit(8)))
            for identifier in ready:
                await deliver(scheduler, identifier)
        except Exception:
            logger.exception("WORKFLOW_EVENT_DISPATCH_FAILED")
        await asyncio.sleep(0.5)
