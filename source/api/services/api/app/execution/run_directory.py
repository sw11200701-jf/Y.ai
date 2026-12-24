"""Workspace-scoped history directory, separate from access to run contents."""
import json
from datetime import datetime, timedelta, timezone
from sqlalchemy import and_, case, exists, func, select
from sqlalchemy.orm import aliased
from app.execution.contracts import TERMINAL_STATUSES
from app.execution.models import ExecutionStep
from app.execution.retained_intents import is_retained
from app.settings import settings
from app.db import Resource, _resource_query


def _origins(query):
    """Identify the entry project, never a workflow embedded in an agent."""
    def field(path):
        return func.json_extract(Resource.payload, "$." + path)

    # An API publication can wrap an agent in a generated workflow. Resolve
    # only the pinned release in this workspace, not the current API version.
    published = aliased(Resource)
    publication_id = field("request.platform_publication.id")
    query = query.outerjoin(published, and_(
        published.tenant_id == Resource.tenant_id, published.workspace_id == Resource.workspace_id,
        published.kind == "platform_publication", published.resource_id == publication_id,
        func.json_extract(published.payload, "$.bundle_sha256") == field("request.platform_publication.sha256"),
    ))
    agent = func.coalesce(field("request.agent_id"), field("request.draft_agent_id"),
                          field("execution_identity.agent_id"))
    workflow = func.coalesce(field("request.workflow_id"), field("request.workflow.id"),
                             field("execution_identity.workflow_id"))
    kind = case(
        (publication_id.is_not(None), func.json_extract(published.payload, "$.bundle.source_identity.kind")),
        (agent.is_not(None), "agent"), (workflow.is_not(None), "workflow"),
        (func.json_type(Resource.payload, "$.request.workflow") == "object", "workflow"),
    )
    identifier = case(
        (publication_id.is_not(None), func.json_extract(published.payload, "$.bundle.source_identity.id")),
        else_=func.coalesce(agent, workflow),
    )
    return query, kind, identifier


def _visible_assets(session, context, references, admin):
    """Look up each live project once, respecting the viewer's published version."""
    from app.asset_archive import live_asset
    from app.asset_publication import view_payload
    from app.errors import AppError

    assets = {}
    for kind in ("agent", "workflow"):
        ids = sorted({key for origin, key in references if origin == kind and isinstance(key, str) and key})
        for offset in range(0, len(ids), 500):
            query = _resource_query(session, kind, None, context, access="view").where(
                Resource.resource_id.in_(ids[offset:offset+500]), live_asset(kind))
            for row in session.scalars(query):
                value = json.loads(row.payload)
                if not admin and row.owner_id != context.operator_id:
                    try:
                        value = view_payload(session, context, row, value)
                    except AppError as exc:
                        if exc.status_code != 404:
                            raise
                        continue
                name = value.get("name")
                if isinstance(name, str) and name.strip():
                    assets[kind, row.resource_id] = {"kind": kind, "id": row.resource_id, "name": name.strip()}
    return assets


def directory(session, context, *, workflow_id=None, agent_id=None, run_id=None):
    from app.run_history_access import viewer
    user = viewer(session, context)
    admin = user is not None and user.role == "super_admin"
    if admin:
        query = select(Resource).where(Resource.kind == "run", Resource.tenant_id == context.tenant_id,
                                       Resource.workspace_id == context.workspace_id)
    else:
        query = _resource_query(session, "run", None, context).where(Resource.owner_id == context.operator_id)
    query, kind, identifier = _origins(query)
    if workflow_id:
        query = query.where(kind == "workflow", identifier == workflow_id)
    if agent_id:
        query = query.where(kind == "agent", identifier == agent_id)
    if run_id:
        query = query.where(Resource.resource_id == run_id)
    # Keep prompts, errors, attachments, execution snapshots and outputs out
    # of the status index. Never load a full run or call the detail endpoint.
    fields = ("status", "mode", "created_at", "updated_at")
    query = query.with_only_columns(
        Resource.resource_id, kind, identifier,
        *(func.json_extract(Resource.payload, "$." + key) for key in fields),
    ).order_by(Resource.id.desc())
    rows = session.execute(query).all()
    assets = _visible_assets(session, context, [(r[1], r[2]) for r in rows], admin) if user else {}
    items = []
    for rid, origin, key, *values in rows:
        item = {field: value for field, value in zip(fields, values) if value is not None}
        item.update(id=rid, directory_entry=True, content_access="checked_on_open",
                    capabilities={"can_resume": False, "can_cancel": False}, artifact_ids=[])
        if user and origin in ("agent", "workflow"):
            # An archived or inaccessible project must not reveal its name or ID.
            item["source_asset"] = assets.get((origin, key), {"kind": origin})
            if origin == "workflow" and not key:
                item["source_asset"]["temporary"] = True
        items.append(item)
    return items


def retention_summary(session, context):
    """Count only the caller's aged records; this is a read-only policy report."""
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=settings.run_retention_days)).isoformat()
    status = func.json_extract(Resource.payload, "$.status")
    updated = func.coalesce(func.json_extract(Resource.payload, "$.updated_at"),
                            func.json_extract(Resource.payload, "$.created_at"))
    issued = exists().where(ExecutionStep.run_id == Resource.resource_id,
                            ExecutionStep.side_effect.is_(True), ExecutionStep.status == "issued")
    rows = _resource_query(session, "run", None, context).with_only_columns(Resource.resource_id, status, issued)
    rows = rows.where(Resource.owner_id == context.operator_id, updated <= cutoff)
    completed, protected = 0, 0
    for identifier, state, unresolved in session.execute(rows):
        if state in TERMINAL_STATUSES and not unresolved and not is_retained(identifier):
            completed += 1
        else:
            protected += 1
    return {"retention_days": settings.run_retention_days, "cutoff": cutoff,
            "completed_over_age": completed, "protected_over_age": protected}
