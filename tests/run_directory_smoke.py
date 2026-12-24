"""Run directly with the API venv, optionally passing the other site's API directory."""
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import time

if __name__ != "__main__":
    raise ImportError("Run this isolated test in its own process")

project = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else project / "source/api/services/api"
tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.update(FINANCE_DATA_DIR=tmp.name, FINANCE_DEVELOPMENT_HTTP="true",
                  FINANCE_ALLOWED_WEB_ORIGINS="http://127.0.0.1:3271", FINANCE_APPLICATION_API_ENABLED="true")
os.environ.pop("DATABASE_URL", None)
sys.path.insert(0, str(target))

from platform_api_smoke import ORIGIN, PREFIX, WORKFLOW, TestClient, app, body, key, post, token
from app.db import SessionLocal, Resource, utc_now, engine
from app.auth_models import User
from app.settings import settings
from sqlalchemy import select

assert settings.data_dir.resolve() == Path(tmp.name).resolve()
assert tmp.name in settings.database_url or settings.data_dir.as_posix() in settings.database_url

with TestClient(app, base_url=ORIGIN, client=("127.0.0.1", 53000)) as owner:
    user = body(post(owner, "/auth/setup", {
        "username": "directory_admin", "password": secrets.token_urlsafe(20) + "@3X"}), 201)["user"]
    workspace = user["workspace_id"]
    flow = body(post(owner, "/workflows", dict(WORKFLOW, name="融资项目材料审阅")), 201)
    linked = body(post(owner, "/workflows", dict(WORKFLOW, name="内部执行流程")), 201)
    agent = body(post(owner, "/agents", {"name": "融资审阅助手", "agent_type": "advanced",
                                          "main_workflow_id": linked["id"]}), 201)
    version = body(post(owner, "/agents/" + agent["id"] + "/publish", {}), 201)
    pub = body(post(owner, "/platform/assets/agent/" + agent["id"] + "/api/publish",
                    {"agent_version_id": version["id"]}), 201)
    other = body(post(owner, "/workflows", dict(WORKFLOW, name=flow["name"])), 201)

    def listing(scope=""):
        return body(owner.get("/api/v1/runs" + scope), 200)["items"]

    def by(kind, asset):
        return {r["id"] for r in listing("?" + kind + "_id=" + asset["id"])}

    def finish(rid):
        for _ in range(160):
            data = body(owner.get("/api/v1/runs/" + rid), 200)
            if data["status"] == "succeeded":
                return data
            time.sleep(.05)
        raise AssertionError((rid, data["status"]))

    assert not listing()
    def direct(**params):
        rid = body(post(owner, "/runs", dict(params, prompt="SECRET-SYNTHETIC-PROMPT")), 202)["id"]
        finish(rid)
        return rid

    first = direct(workflow_id=flow["id"])
    second = direct(workflow_id=flow["id"])
    third = direct(agent_id=agent["id"], agent_version_id=version["id"])
    external = TestClient(app, base_url=ORIGIN)
    raw = key(owner, workspace, access="write", execute=True, all_resources=True, allow_create=True)
    headers = {"Authorization": "Bearer " + token(external, raw), "Idempotency-Key": "directory-agent-1"}
    fourth = body(external.post(f"{PREFIX}/spaces/{workspace}/publications/{pub['id']}/invoke",
                                headers=headers, json={"parameters": {}}), 202)["run_id"]
    finish(fourth)
    external.close()
    assert by("workflow", flow) == {first, second}
    assert by("agent", agent) == {third, fourth}
    assert not by("workflow", linked)
    assert not by("workflow", other)
    assert owner.get("/api/v1/runs?workflow_id=" + flow["id"] + "&agent_id=" + agent["id"]).status_code == 422
    rows = listing()
    assert len(rows) == 4
    assert "SECRET-SYNTHETIC-PROMPT" not in json.dumps(rows)
    for item in rows:
        origin = flow if item["id"] in (first, second) else agent
        expected = {"kind": "workflow" if origin is flow else "agent", "id": origin["id"], "name": origin["name"]}
        assert item["source_asset"] == expected, item
        assert finish(item["id"])["source_asset"] == expected
        assert not set(item).intersection({"request", "workflow_snapshot", "outputs", "error", "agent_snapshots"})
    print("DIRECT_AND_PUBLISHED_PROJECT_SCOPE_OK")
    with SessionLocal() as session:
        def lookup(kind, key):
            return session.scalar(select(Resource).where(Resource.kind == kind, Resource.resource_id == key))

        row = lookup("run", first)
        def insert(kind, key, data, space=workspace):
            session.add(Resource(kind=kind, resource_id=key, tenant_id=row.tenant_id, workspace_id=space,
                                 owner_id=user["id"], payload=json.dumps(data), created_at=utc_now(), updated_at=utc_now()))

        def fixture(identifier, req):
            insert("run", identifier, {"id": identifier, "request": req, "status": "succeeded", "mode": "demo"})

        fixture("draft", {"draft_agent_id": agent["id"], "workflow": {"id": linked["id"]}})
        fixture("unsaved", {"workflow": {"name": "UNSAVED-SECRET"}})
        fixture("expired", {"platform_publication": {"id": pub["id"], "sha256": "wrong"},
                            "workflow": {"id": linked["id"]}})
        insert("workflow", "foreign", {"name": "FOREIGN-SECRET"}, "other-space")
        fixture("cross", {"workflow_id": "foreign"})
        insert("asset_archive", str(lookup("workflow", flow["id"]).id), {})
        session.commit()
    items = {r["id"]: r for r in listing()}
    assert items["unsaved"]["source_asset"] == {"kind": "workflow", "temporary": True}
    assert items["cross"]["source_asset"] == {"kind": "workflow"}
    assert items[first]["source_asset"] == {"kind": "workflow"}
    assert items["draft"]["source_asset"]["name"] == agent["name"]
    assert "source_asset" not in items["expired"]
    assert not by("workflow", linked)
    assert by("agent", agent) == {third, fourth, "draft"}
    print("DRAFT_ARCHIVE_TENANT_AND_PUBLICATION_PIN_OK")

    with SessionLocal() as session:
        subject = session.get(User, user["id"])
        subject.role, subject.role_id = "member", None
        lookup("agent", agent["id"]).owner_id = "different-user"
        marker = lookup("workspace_asset_publication", str(lookup("agent", agent["id"]).id))
        if marker:
            marker.payload = json.dumps(dict(json.loads(marker.payload), owner_id="different-user",
                                              user_ids=[], role_ids=[], visibility="private"))
        session.commit()
    items = {r["id"]: r for r in listing()}
    assert items[third]["source_asset"] == {"kind": "agent"}
    assert agent["name"] not in json.dumps(items, ensure_ascii=False)
    print("REVOKED_NAME_HIDDEN_OK")
engine.dispose()
tmp.cleanup()
