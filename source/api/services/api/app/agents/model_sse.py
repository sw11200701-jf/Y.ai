"""Bounded completed chat SSE decoding; no incremental browser delivery/retry."""
import json

def decode_chat_sse(body, *, allow_tools=False):
    def invalid(): raise ValueError('Invalid bounded chat SSE')
    if not isinstance(body, (bytes, bytearray)) or len(body) > 262144: invalid()
    try: source = bytes(body).decode('utf-8', errors='strict').replace('\r\n', '\n').replace('\r', '\n')
    except UnicodeError: invalid()
    content, reasoning, data = [], [], []
    from .deepseek_tools import MAX_READ_CALLS
    fragments = {}
    usage, finish, done, count = {}, None, False, 0
    for line in [*source.split('\n'), '']:
        if line.startswith(':'): continue
        if line:
            field, separator, value = line.partition(':')
            if field == 'data' and separator: data.append(value[1:] if value.startswith(' ') else value)
            continue
        if not data: continue
        value, data = '\n'.join(data), []
        count += 1
        if count > 4096 or done: invalid()
        if value == '[DONE]':
            done = True
            continue
        try: event = json.loads(value, parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
        except (ValueError, TypeError, RecursionError): invalid()
        if not isinstance(event, dict) or 'error' in event or not isinstance(event.get('choices'), list) or len(event['choices']) > 1: invalid()
        if event.get('usage') is not None:
            if not isinstance(event['usage'], dict): invalid()
            usage = {key: number for key, number in event['usage'].items() if key in {'prompt_tokens', 'completion_tokens', 'total_tokens'} and type(number) is int and number >= 0}
        for choice in event['choices']:
            if not isinstance(choice, dict) or type(choice.get('index', 0)) is not int or choice.get('index', 0) != 0: invalid()
            delta = choice.get('delta', {})
            if not isinstance(delta, dict): invalid()
            calls = delta.get('tool_calls')
            if calls is not None and calls != []:
                if not allow_tools or finish is not None or not isinstance(calls, list) or len(calls) > MAX_READ_CALLS:
                    invalid()
                for part in calls:
                    if (not isinstance(part, dict) or type(part.get('index')) is not int
                            or not 0 <= part['index'] < MAX_READ_CALLS or part.get('type') not in (None, 'function')):
                        invalid()
                    fn = part.get('function', {})
                    if not isinstance(fn, dict): invalid()
                    current = fragments.setdefault(part['index'], {'arguments': []})
                    for key, field in [('id', part.get('id')), ('name', fn.get('name'))]:
                        if field is not None:
                            if key in current or not isinstance(field, str) or not 1 <= len(field) <= 100: invalid()
                            current[key] = field
                    if fn.get('arguments') is not None:
                        if not isinstance(fn['arguments'], str): invalid()
                        current['arguments'].append(fn['arguments'])
            if finish is not None and any(delta.get(key) for key in ('content', 'reasoning_content')): invalid()
            for name, target in [('content', content), ('reasoning_content', reasoning)]:
                fragment = delta.get(name)
                if fragment is not None:
                    if not isinstance(fragment, str): invalid()
                    target.append(fragment)
            # Independent encrypted_content/signature packets are ignored. Never
            # serialize private continuation data into the public model result.
            reason = choice.get('finish_reason')
            if reason is not None:
                if not isinstance(reason, str) or finish is not None: invalid()
                finish = reason
    if not done: invalid()
    message = {'content': ''.join(content), 'reasoning_content': ''.join(reasoning)}
    if finish == 'tool_calls':
        if not allow_tools or not fragments or sorted(fragments) != list(range(len(fragments))): invalid()
        message['tool_calls'] = calls = []
        for index in range(len(fragments)):
            part = fragments[index]
            if not part.get('id') or not part.get('name') or not part['arguments']: invalid()
            calls.append({'id': part['id'], 'type': 'function',
                          'function': {'name': part['name'], 'arguments': ''.join(part['arguments'])}})
        if len({call['id'] for call in calls}) != len(calls): invalid()
    elif finish not in {'stop', 'length', 'content_filter'} or fragments:
        invalid()
    return {'choices': [{'message': message, 'finish_reason': finish}], 'usage': usage}
