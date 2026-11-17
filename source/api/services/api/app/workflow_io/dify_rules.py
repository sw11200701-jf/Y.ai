"""Recognize a finite, literal lookup in a Dify Python node without executing it."""
import ast


def literal_rules(data):
    language, source = data.get('code_language'), data.get('code')
    if language != 'python3' or not isinstance(source, str) or len(source) > 12000:
        return None
    if data.get('outputs') != {'instruction': {'type': 'string', 'children': None}}:
        return None
    bindings = data.get('variables')
    if not isinstance(bindings, list) or len(bindings) != 2 or any(not isinstance(v, dict) for v in bindings):
        return None
    by_name = {v.get('variable'): v.get('value_selector') for v in bindings if isinstance(v.get('variable'), str)}
    if set(by_name) != {'kind', 'focus'}:
        return None
    try:
        function, = ast.parse(source).body
        lookup, condition, _ = function.body
        if not isinstance(lookup.value, ast.Dict) or len(lookup.value.keys) > 32:
            return None
        kinds = condition.test.values[0].comparators
        if len(kinds) != 1 or not isinstance(kinds[0], ast.Constant) or not isinstance(kinds[0].value, str):
            return None
        kind = kinds[0].value
        template = ast.parse('def main(kind: str, focus: str) -> dict:\n'
                             '    rules = {}\n'
                             '    if kind != "kind" or focus not in rules:\n'
                             '        raise ValueError("Unknown role or focus")\n'
                             '    return {"instruction": rules[focus]}\n').body[0]
        template.body[0].value = lookup.value
        template.body[1].test.values[0].comparators[0] = kinds[0]
        if ast.dump(template) != ast.dump(function):
            return None
        entries = []
        for key, value in zip(lookup.value.keys, lookup.value.values, strict=True):
            if not all(isinstance(part, ast.Constant) and isinstance(part.value, str) and part.value for part in (key, value)):
                return None
            entries.append({'focus': key.value, 'kind': kind, 'instruction': value.value})
        if not entries or len({row['focus'] for row in entries}) != len(entries):
            return None
        return by_name, entries
    except (ValueError, TypeError, SyntaxError, RecursionError, AttributeError, IndexError):
        return None
