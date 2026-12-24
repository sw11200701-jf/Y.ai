"""Interactive history authorization. Never used by execution, approval or key APIs."""
import json
from sqlalchemy import select
from app.db import Resource, get_resource
from app.errors import AppError
from app.execution.models import ExecutionRun


def _deny():
    raise AppError("NOT_FOUND", "运行不存在或无权访问", 404)


def viewer(session, context):
    from app.auth import validate_context
    if (context.principal_type != "human" or not context.session_id or
            getattr(context, "event_authority", False)):
        return None
    user = validate_context(context, session)
    if user.must_change_password or user.id != context.actor_id or user.id != context.operator_id:
        _deny()
    return user


def is_admin(session, context):
    user = viewer(session, context)
    return user is not None and user.role == "super_admin"


def scoped(session, context, kind, identifier):
    if not isinstance(identifier, str) or not 1 <= len(identifier) <= 160:
        _deny()
    return session.scalar(select(Resource).where(
        Resource.tenant_id == context.tenant_id, Resource.workspace_id == context.workspace_id,
        Resource.kind == kind, Resource.resource_id == identifier).execution_options(populate_existing=True))


def _owner_read(session, context, row, execution, run):
    """A key owner can inspect their own invocation with current resource permissions."""
    from app.platform_api import digest, _rule, LEVELS
    from app.data_access import authorize_data_resource, policy_version
    from app.data_models import DataDerivation
    from app.execution.storage import authorize_dependencies
    key_id = execution.principal_id
    auth = scoped(session, context, "platform_run_authorization", row.resource_id)
    key = scoped(session, context, "platform_api_key", key_id)
    binding = scoped(session, context, "platform_resource_binding", digest("run|" + row.resource_id + "|" + key_id))
    if (row.owner_id != context.operator_id or not auth or auth.owner_id != key_id
            or not key or key.owner_id != row.owner_id or not binding or binding.owner_id != key_id
            or json.loads(binding.payload) != {"kind":"run","key_id":key_id,"resource_id":row.resource_id}):
        _deny()
    data = json.loads(key.payload)
    grant = next((g for g in data["spaces"] if g["workspace_id"] == context.workspace_id), None)
    if not data.get("active") or data.get("owner_id") != row.owner_id or not grant:
        _deny()
    req = run.get("request", {})
    resource = req.get("agent_id") or req.get("workflow_id") or (req.get("workflow") or {}).get("id")
    kind = "agent" if req.get("agent_id") else "workflow"
    if not resource or _rule(grant, kind, resource)[0] < LEVELS["read"]:
        _deny()
    get_resource(session, kind, resource, context)
    revision = policy_version(session, context)
    for link in session.scalars(select(DataDerivation).where(DataDerivation.resource_pk == row.id)):
        source = session.get(Resource, link.source_pk)
        if (link.actor_id != key_id or link.policy_revision != revision or not source
                or (source.tenant_id, source.workspace_id) != (context.tenant_id, context.workspace_id)):
            _deny()
        for action in {"use", link.required_action}:
            authorize_data_resource(session=session, context=context, kind=source.kind,
                                    resource_id=source.resource_id, action=action)
    authorize_dependencies(session, context, run, models=True)


def history_run(session, context, run_id):
    from app.execution.trace import authorize_view
    user = viewer(session, context)
    if user is None:
        return authorize_view(session, context, run_id)
    row = scoped(session, context, "run", run_id)
    if not row or (row.owner_id != user.id and user.role != "super_admin"):
        _deny()
    execution = session.get(ExecutionRun, run_id, populate_existing=True)
    if execution and (execution.tenant_id, execution.workspace_id) != (context.tenant_id, context.workspace_id):
        _deny()
    run = json.loads(row.payload)
    if run.get("id") != run_id:
        _deny()
    if user.role == "super_admin":
        return run
    if execution and execution.principal_id != user.id and run.get("request", {}).get("platform_publication"):
        _owner_read(session, context, row, execution, run)
        return run
    return authorize_view(session, context, run_id)


def admin_output(session, context, kind, identifier, parent=None):
    """Only follow reciprocal links to persisted outputs within the same space."""
    if kind not in {"dataset", "artifact"} or not is_admin(session, context):
        return None
    row = scoped(session, context, kind, identifier)
    if not row:
        _deny()
    value = json.loads(row.payload)
    rid = value.get("run_id")
    if not rid and kind == "dataset" and parent is not None:
        rid = parent["id"]
    if not rid and kind == "dataset":
        # Historical datasets store the link on the run only.
        from sqlalchemy import func
        rid = session.scalar(select(Resource.resource_id).where(
            Resource.kind == "run", Resource.tenant_id == context.tenant_id,
            Resource.workspace_id == context.workspace_id,
            func.json_extract(Resource.payload, "$.dataset_id") == identifier).limit(1))
    if not rid:
        return None
    run = parent if parent is not None else history_run(session, context, rid)
    ids = run.get(kind + "_ids") or []
    if (rid != run["id"] or value.get("id", identifier) != identifier or
            (identifier not in ids and not (kind == "dataset" and identifier == run.get("dataset_id")))):
        _deny()
    return value
