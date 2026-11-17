"""Run against a fresh SQLite data directory; uses synthetic data only."""
import time
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from model_network_smoke import ORIGIN, body, post


def graph(name, start, *steps):
    nodes = [start, *steps]
    return {"name": name, "mode": "demo", "schemaVersion": "2.0", "nodes": nodes,
            "edges": [{"source": a["id"], "target": b["id"]} for a, b in zip(nodes, nodes[1:])]}


def output(ref):
    return {"id": "out", "type": "output", "inputs": {"value": {"$ref": ref}}}


def activate(client, definition):
    workflow = body(post(client, "/workflows", definition), 201)
    body(post(client, f"/workflows/{workflow['id']}/publish", {
        "expected_graph_sha256": workflow["graph_sha256"], "visibility": "private",
        "expected_revision": 0,
    }), 201)
    return workflow


def get(client, path):
    return body(client.get("/api/v1" + path), 200)


def wait(get_value, ready, limit=18):
    deadline = time.monotonic() + limit
    while time.monotonic() < deadline:
        value = get_value()
        if ready(value):
            return value
        time.sleep(0.1)
    raise AssertionError(value)


def occurrence(client, run_id):
    run = wait(lambda: get(client, f"/runs/{run_id}"), lambda value: value["status"] == "succeeded")
    return run["outputs"]["value"]


def result(client, identifier):
    path = f"/workflows/events/deliveries/{identifier}"
    receipt = wait(lambda: get(client, path), lambda value: value["status"] != "scheduled")
    assert receipt["status"] == "delivered", receipt
    return receipt


def client():
    return TestClient(app, base_url=ORIGIN, client=("127.0.0.1", 53000))


if __name__ == "__main__":
    account = {"username": "workflow_event_owner", "password": "SyntheticEventFixture!729"}
    start = {"id": "start", "type": "start"}
    with client() as c:
        body(post(c, "/auth/setup", account), 201)
        def define(name):
            return body(post(c, "/workflows/events", {
                "name": name, "fields": [{"name": "invoice", "type": "string"}],
            }), 201)["id"]

        first, second = define("Expense flagged"), define("Expense follow-up")

        def trigger(event):
            return {"id": "entry", "type": "trigger", "config": {"event_id": event}}

        def emit(event, invoice, schedule="immediate", **timing):
            return {"id": "send", "type": "event_emit",
                    "config": {"event_id": event, "schedule": schedule, **timing},
                    "inputs": {"payload": {"invoice": invoice}}}

        emitter = graph("Submit expense", start, emit(first, "SYN-42"), output("nodes.send.occurrence_id"))
        denied = body(post(c, "/workflows", emitter), 422)
        assert denied["error"]["code"] == "EVENT_RECEIVER_REQUIRED"
        target = activate(c, graph("Follow-up", trigger(second), output("nodes.entry.payload")))
        middle = activate(c, graph("Review", trigger(first),
                                   emit(second, {"$ref": "nodes.entry.payload.invoice"}),
                                   output("nodes.send.occurrence_id")))
        invalid = graph("Missing field", start, emit(first, "SYN-42"), output("nodes.send.occurrence_id"))
        invalid["nodes"][1]["inputs"]["payload"] = {}
        assert body(post(c, "/workflows", invalid), 422)["error"]["code"] == "EVENT_FIELDS_INVALID"
        assert body(post(c, "/runs", {"workflow_id": target["id"], "prompt": "Manual attempt"}), 422)["error"]["code"] == "EVENT_ENTRY_REQUIRED"
        original = body(post(c, "/runs", {"workflow_id": activate(c, emitter)["id"], "prompt": "Synthetic input"}), 202)
        main_id = result(c, occurrence(c, original["id"]))["run_id"]
        assert main_id != original["id"]
        assert {item["id"] for item in get(c, f"/runs?workflow_id={middle['id']}")["items"]} == {main_id}
        assert get(c, "/runs?agent_id=agent_unrelated")["items"] == []
        final = result(c, occurrence(c, main_id))
        assert final["source_run_id"] == main_id
        assert occurrence(c, final["run_id"]) == {"invoice": "SYN-42"}
        delayed = graph("Delayed expense", start, emit(first, "SYN-43", "delay", delay_seconds=5),
                        output("nodes.send.occurrence_id"))
        run = body(post(c, "/runs", {"workflow_id": activate(c, delayed)["id"], "prompt": "Synthetic input"}), 202)
        delivery = occurrence(c, run["id"])
        assert get(c, f"/workflows/events/deliveries/{delivery}")["status"] == "scheduled"
    with client() as c:
        body(post(c, "/auth/login", account), 200)
        target_run = result(c, delivery)["run_id"]
        second_run = result(c, occurrence(c, target_run))["run_id"]
        assert occurrence(c, second_run) == {"invoice": "SYN-43"}
        assert result(c, delivery)["run_id"] == target_run
        due = datetime.now(timezone.utc) + timedelta(seconds=8)
        fixed = graph("Scheduled expense", start, emit(first, "SYN-44", "at", scheduled_at=due.isoformat()),
                      output("nodes.send.occurrence_id"))
        run = body(post(c, "/runs", {"workflow_id": activate(c, fixed)["id"], "prompt": "Synthetic input"}), 202)
        occurrence_id = occurrence(c, run["id"])
        assert get(c, f"/workflows/events/deliveries/{occurrence_id}")["status"] == "scheduled"
        triggered = result(c, occurrence_id)
        assert triggered["scheduled_at"] == due.isoformat()
        assert datetime.fromisoformat(get(c, f"/runs/{triggered['run_id']}")["created_at"]) >= due
        final = result(c, occurrence(c, triggered["run_id"]))
        assert occurrence(c, final["run_id"]) == {"invoice": "SYN-44"}
    print("PASS binding validation, event-to-event data, durable delayed dispatch and independent run IDs")
