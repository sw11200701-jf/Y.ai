"""Dify import records, bounded ZIP selection and executing a round-tripped branch graph."""
from io import BytesIO
import json
from pathlib import Path
import sys
import time
from copy import deepcopy
from zipfile import ZipFile

from fastapi.testclient import TestClient

from app.main import app
from app.workflow_io import export_workflow, preview_import
from app.workflow_io.parsing import dump, parse
from model_network_smoke import ORIGIN, body, post


def branch_fixture():
    def wrapped(identifier, kind, **data):
        return {"id": identifier, "type": "custom", "data": {"type": kind, "title": identifier, **data}}

    def edge(source, target, port="source"):
        return {"source": source, "target": target, "sourceHandle": port}

    def condition(field, value):
        return {"variable_selector": ["start", field], "comparison_operator": "is", "value": value, "varType": "string"}

    nodes = [
        wrapped("start", "start", variables=[{"type": "text-input", "variable": field, "required": True}
                                              for field in ("kind", "mode")]),
        wrapped("choose", "if-else", cases=[
            {"case_id": "first", "logical_operator": "and", "conditions": [condition("kind", "WT"), condition("mode", "full")]},
            {"case_id": "second", "logical_operator": "or", "conditions": [condition("kind", "WT"), condition("kind", "TOC")]},
        ]),
        *[wrapped(key, "template-transform", template=key, variables=[]) for key in ("primary", "secondary", "fallback")],
        wrapped("merge", "variable-aggregator", output_type="string", variables=[[key, "output"] for key in ("primary", "secondary", "fallback")]),
        wrapped("end", "end", outputs=[{"variable": "route", "value_selector": ["merge", "output"]}]),
    ]
    edges = [edge("start", "choose"), edge("choose", "primary", "first"), edge("choose", "secondary", "second"),
             edge("choose", "fallback", "false"), *[edge(key, "merge") for key in ("primary", "secondary", "fallback")],
             edge("merge", "end")]
    return {"kind": "app", "version": "0.3.0", "app": {"name": "Dify branches", "mode": "workflow"},
            "workflow": {"graph": {"nodes": nodes, "edges": edges}}}


def upload(client, path, content, filename, data=None, expected=200):
    csrf = body(client.get("/api/v1/auth/csrf"), 200)["csrf_token"]
    response = client.post("/api/v1/workflows/" + path, files={"file": (filename, content)},
                           data=data or {}, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
    return body(response, expected)


def confirm(client, preview, raw, name, key, **data):
    return upload(client, "file-confirm", raw, name, {
        "preview_token": preview["preview_token"], "source_hash": preview["source_hash"],
        "idempotency_key": key, **data,
    })


def run(client, workflow, kind, mode):
    result = body(post(client, "/runs", {"workflow_id": workflow["id"], "prompt": "Synthetic test",
                                        "inputs": {"kind": kind, "mode": mode}}), 202)
    path = "/api/v1/runs/" + result["id"]
    for _ in range(160):
        result = body(client.get(path), 200)
        if result["status"] not in {"queued", "running", "resuming"}:
            assert result["status"] == "succeeded", result.get("error")
            return result["outputs"]["route"]
        time.sleep(.1)
    raise AssertionError("Workflow did not finish")


def main():
    fixture = branch_fixture()
    raw = dump(fixture, "yaml").encode()
    unsupported = branch_fixture()
    unsupported["workflow"]["graph"]["nodes"][2]["data"] = {"type": "code", "title": "Unadapted script",
                                                               "code": "def main(): return {}"}
    unsupported = dump(unsupported, "yaml").encode()
    stream = BytesIO()
    with ZipFile(stream, "w") as archive:
        archive.writestr("flows/branch.yml", raw)
        archive.writestr("flows/needs-work.yml", unsupported)
        archive.writestr("sample.xlsx", b"not parsed")
    archives = [("fixture.zip", stream.getvalue())]
    archives.extend((Path(path).name, Path(path).read_bytes()) for path in sys.argv[1:])
    converted = preview_import(raw)
    assert converted["can_confirm"], converted["diagnostics"]
    exported = export_workflow(converted["workflow"], format="dify-yaml")
    assert exported["content"], exported["diagnostics"]
    roundtrip = exported["content"].encode()
    native_canvas = deepcopy(converted["workflow"])
    native_canvas["ui"]["field_contract"] = "business_v1"
    native_canvas["ui"]["draft"] = True
    native_canvas["input_schema"].update(additionalProperties=False)
    native_canvas["input_schema"]["properties"]["amount"] = {"type": "number"}
    native_canvas["nodes"][0]["input_schema"] = {"type": "object", "properties": {}, "required": [], "additionalProperties": False}
    native_file = export_workflow(native_canvas, format="dify-yaml")
    assert native_file["content"], native_file["diagnostics"]
    numeric_import = preview_import(native_file["content"].encode())
    assert numeric_import["can_confirm"] and numeric_import["workflow"]["input_schema"]["properties"]["amount"]["type"] == "number"
    with TestClient(app, base_url=ORIGIN, client=("127.0.0.1", 53000)) as client:
        body(post(client, "/auth/setup", {"username": "migration_fixture", "password": "SyntheticMigration!729"}), 201)
        for archive_name, zipped in archives:
            listing = upload(client, "file-preview", zipped, archive_name)
            assert len(listing["archive_entries"]) == 2 and not listing["workflow"]
            for index, member in enumerate(listing["archive_entries"]):
                preview = upload(client, "file-preview", zipped, archive_name, {"archive_entry": member})
                if member.endswith("/branch.yml"):
                    assert preview["can_confirm"]
                    continue
                assert preview["can_save_migration"] and not preview["can_confirm"]
                if member.endswith(("/SOC-review-text.yml", "/SOC-review.yml")):
                    assert not any(d["severity"] in {"unsupported", "lossy"} for d in preview["diagnostics"]), preview["diagnostics"]
                    visual = member.endswith("/SOC-review.yml")
                    assert len(preview["bindings"]) == (2 if visual else 1)
                    assert sum(slot.get("requires_vision") is True for slot in preview["bindings"]) == int(visual)
                    assert preview["workflow"]["interchange"]["dify"]["local_files"]["packet"] == "document"
                    draft = confirm(client, preview, zipped, archive_name, f"{archive_name}-{index}",
                                    archive_entry=member, save_migration="true")["workflow"]
                    assert any(node["type"] == "document_extractor" for node in draft["nodes"])
                    assert all(node["type"] != "code" for node in draft["nodes"])
                    assert draft["edges"] == preview["workflow"]["edges"]
                    print("READY TO BIND", member, len(draft["nodes"]), len(draft["edges"]))
                    continue
                saved = confirm(client, preview, zipped, archive_name, f"{archive_name}-{index}",
                                archive_entry=member, save_migration="true")["workflow"]
                graph = saved["ui"]["dify_migration"]["source"]["workflow"]["graph"]
                assert len(saved["nodes"]) == len(graph["nodes"])
                assert len(saved["edges"]) == len(graph["edges"])
                assert any(node["ui"].get("dify_placeholder") for node in saved["nodes"])
                fetched = body(client.get("/api/v1/workflows/" + saved["id"]), 200)
                assert fetched["graph_sha256"] == saved["graph_sha256"]
                fetched["name"] += " · 编辑验证"
                csrf = body(client.get("/api/v1/auth/csrf"), 200)["csrf_token"]
                saved = body(client.put("/api/v1/workflows/" + saved["id"], json=fetched,
                                        headers={"Origin": ORIGIN, "X-CSRF-Token": csrf}), 200)
                reopened = body(client.get("/api/v1/workflows/" + saved["id"]), 200)
                assert reopened["name"].endswith(" · 编辑验证") and reopened["ui"].get("dify_migration")
                assert len(reopened["nodes"]) == len(graph["nodes"]) and len(reopened["edges"]) == len(graph["edges"])
                denied = body(post(client, "/runs", {"workflow_id": saved["id"], "prompt": "Synthetic"}), 422)
                assert denied["error"]["code"] == "WORKFLOW_MIGRATION_REQUIRED"
                assert body(post(client, f"/workflows/{saved['id']}/migration-complete", {
                    "expected_graph_sha256": saved["graph_sha256"],
                }), 422)["error"]["code"] == "WORKFLOW_MIGRATION_REQUIRED"
                portable = export_workflow(saved, format="native-json")
                assert preview_import(portable["content"].encode())["can_save_migration"]
                assert export_workflow(saved, format="dify-yaml")["diagnostics"][-1]["code"] == "MIGRATION_DRAFT"
                print("DRAFT", member, len(saved["nodes"]), len(saved["edges"]))
        checked = upload(client, "file-preview", roundtrip, "roundtrip.yml")
        assert checked["can_confirm"], checked["diagnostics"]
        saved = confirm(client, checked, roundtrip, "roundtrip.yml", "roundtrip")["workflow"]
        for kind, mode, route in [("WT", "full", "primary"), ("WT", "short", "secondary"),
                                  ("TOC", "short", "secondary"), ("OTHER", "short", "fallback")]:
            assert run(client, saved, kind, mode) == route
        unknown_version, _ = parse(roundtrip)
        unknown_version["version"] = "0.5.0"
        reviewed_source = dump(unknown_version, "yaml").encode()
        review = upload(client, "file-preview", reviewed_source, "review.yml")
        assert review["can_save_migration"]
        pending = confirm(client, review, reviewed_source, "review.yml", "review", save_migration="true")["workflow"]
        resolved = body(post(client, f"/workflows/{pending['id']}/migration-complete", {
            "expected_graph_sha256": pending["graph_sha256"],
        }), 200)
        assert not resolved["ui"].get("dify_migration") and run(client, resolved, "WT", "full") == "primary"
        model_workflow = branch_fixture()
        model_workflow["workflow"]["graph"]["nodes"][2]["data"] = {
            "type": "llm", "title": "Model needs binding",
            "model": {"provider": "test", "name": "fixture", "mode": "chat", "completion_params": {"temperature": .1}},
            "prompt_template": [{"role": "user", "text": "Review {{#start.kind#}}"}],
        }
        model_workflow["workflow"]["graph"]["nodes"][5]["data"]["variables"][0] = ["primary", "text"]
        model_raw = dump(model_workflow, "yaml").encode()
        model_preview = upload(client, "file-preview", model_raw, "model.yml")
        assert model_preview["bindings"] and model_preview["can_save_migration"] and not model_preview["can_confirm"]
        pending_model = confirm(client, model_preview, model_raw, "model.yml", "model", save_migration="true")["workflow"]
        assert any(node["config"].get("model_config_id") == "__REBIND_MODEL__" for node in pending_model["nodes"] if node["type"] == "llm")
        provider = body(post(client, '/model-providers', {'name': 'Binding test', 'base_url': 'https://example.com/v1', 'auth_type': 'none'}), 201)
        destination = body(post(client, f"/model-providers/{provider['id']}/models", {
            'name': 'DeepSeek binding test', 'model_name': 'deepseek-test', 'capabilities': {'parameters': ['max_tokens']},
        }), 201)
        resolution = [{'key': model_preview['bindings'][0]['key'], 'kind': 'model', 'target': {
            'model_config_id': destination['id'], 'model_config_version': destination['config_version'],
        }}]
        migrated = confirm(client, model_preview, model_raw, 'model.yml', 'bound-model', binding_resolutions=json.dumps(resolution))
        model_node, = (node for node in migrated['workflow']['nodes'] if node['type'] == 'llm')
        assert model_node['config']['model_parameters'] == {}
        assert any(item['code'] == 'DIFY_MODEL_PARAMETERS_OMITTED' for item in migrated['report']['diagnostics'])
    print("PASS ZIP selection; migration save/reopen and execution gate; native portability; Dify roundtrip and all branches")


if __name__ == "__main__":
    main()
