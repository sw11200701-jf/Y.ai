"""A migration canvas preserves every imported Dify node and edge."""
from copy import deepcopy
import re

from app.runner.registry import definition
from .parsing import FileError


def migration_info(workflow):
    ui = workflow.get("ui")
    return ui.get("dify_migration") if isinstance(ui, dict) else None


def attach_migration(workflow, source, diagnostics):
    result = deepcopy(workflow)
    result['ui'] = {**result.get('ui', {}), 'field_contract': 'business_v1', 'draft': True,
                    'dify_migration': {'source_version': str(source.get('version', '')),
                                       'diagnostics': deepcopy(diagnostics[:150]), 'source': deepcopy(source)}}
    return result


def migration_canvas(source, converted, diagnostics):
    if not isinstance(source, dict) or source.get("kind") != "app" or not isinstance(source.get("app"), dict):
        return None
    body = source.get("workflow")
    graph = body.get("graph") if isinstance(body, dict) else None
    if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), list) or not isinstance(graph.get("edges"), list):
        return None
    original = graph["nodes"]
    if not 1 <= len(original) <= 64 or len(graph["edges"]) > 256:
        raise FileError("FILE_LIMIT", "迁移草稿最多支持 64 个节点和 256 条连线")
    ids = {}
    for index, node in enumerate(original):
        if (not isinstance(node, dict) or not isinstance(node.get("id"), str) or node["id"] in ids
                or not isinstance(node.get("data"), dict) or not isinstance(node["data"].get("type"), str)):
            raise FileError("DIFY_INVALID", "Dify 节点的标识或类型无效")
        ids[node["id"]] = f"n{index}"

    by_id = {node["id"]: node for node in (converted or {}).get("nodes", [])}
    unconverted = set()
    for item in diagnostics:
        if item["severity"] not in {"unsupported", "lossy"}:
            continue
        matched = re.match(r"^\$\.workflow\.graph\.nodes\[(\d+)\]", item["path"])
        if matched:
            unconverted.add(int(matched[1]))
    nodes = []
    for index, raw in enumerate(original):
        data, identifier = raw["data"], ids[raw["id"]]
        candidate = by_id.get(identifier)
        cases = data.get("cases")
        multiple_cases = data["type"] == "if-else" and isinstance(cases, list) and len(cases) > 1
        placeholder = (index in unconverted or multiple_cases or data['type'] == 'code' or not candidate
                       or definition(candidate.get("type")) is None)
        location = raw.get("position")
        if (not isinstance(location, dict) or any(type(location.get(k)) not in {int, float}
                or abs(location[k]) > 1_000_000 for k in ("x", "y"))):
            location = {"x": index % 4 * 300, "y": index // 4 * 180}
        else:
            location = {key: location[key] for key in ("x", "y")}
        label = str(data.get("title") or data["type"])[:160]
        node = {"id": identifier, "type": "code", "config": {}, "inputs": {}} if placeholder else deepcopy(candidate)
        node["ui"] = {"label": ("待适配 · " if placeholder else "") + label, "position": location,
                      "dify_type": data["type"], "dify_placeholder": placeholder}
        node["interchange"] = {"dify_id": raw["id"], "original_data": deepcopy(data)}
        nodes.append(node)
    edges, seen = [], set()
    for edge in graph["edges"]:
        if not isinstance(edge, dict) or not isinstance(edge.get("source"), str) or not isinstance(edge.get("target"), str):
            raise FileError("DIFY_INVALID", "Dify 连线结构无效")
        source_id, target_id = ids.get(edge["source"]), ids.get(edge["target"])
        if source_id is None or target_id is None:
            raise FileError("DIFY_INVALID", "Dify 连线引用了不存在的节点")
        handle = edge.get("sourceHandle", "source")
        if not isinstance(handle, str) or len(handle) > 160:
            raise FileError("DIFY_INVALID", "Dify 连线端口无效")
        origin = nodes[int(source_id[1:])]
        port = "default" if handle in {"source", "default"} else handle
        if origin["type"] == "if_else" and not origin["ui"]["dify_placeholder"]:
            port = "false" if handle == "false" else "true"
        key = (source_id, target_id, port)
        if key not in seen:
            seen.add(key)
            edges.append({"source": source_id, "target": target_id, "source_port": port, "target_port": "default"})
        ports = origin["ui"].setdefault("dify_ports", [])
        if port not in ports:
            ports.append(port)
    name = source["app"].get("name") or "Dify 工作流"
    if not isinstance(name, str):
        raise FileError("DIFY_INVALID", "Dify 应用名称无效")
    fields = (converted or {}).get("input_schema") or {"type": "object"}
    return attach_migration({"name": name[:180], "schemaVersion": "2.0", "mode": "demo", "input_schema": fields,
                             "nodes": nodes, "edges": edges}, source, diagnostics)
