"""Permission-scoped reference generated from the same routes that serve requests."""
import json
import re
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from app.auth import identity
from app.db import get_session
from app.rbac import require_any_permission

router = APIRouter(tags=['api-documentation'])
GROUPS = {'platform': ('api.docs.platform', '平台 API：账号、权限、知识与数据'),
          'applications': ('api.docs.applications', '已发布智能体与工作流 API'),
          'models': ('api.docs.models', '模型平台管理 API')}
METHODS = {'get', 'post', 'put', 'patch', 'delete'}


def initialize_permissions():
    """One-time additive default for existing super-admin roles, never other roles."""
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.auth_models import User
    from app.feature_policy import seed_documentation_permissions
    from app.platform_api import write_lock
    with SessionLocal.begin() as session:
        write_lock(session)
        for tenant, workspace in session.execute(select(User.tenant_id, User.workspace_id).distinct()):
            seed_documentation_permissions(session, tenant, workspace)


def group_for(path):
    if path.startswith('/api/platform/v1/'):
        return 'platform'
    if path.startswith('/api/open/v1/'):
        return 'applications'
    if re.match(r'^/api/v1/(model-providers|models|model-provider-presets|model-catalog)(/|$)', path):
        return 'models'


def resolve(schema, schemas):
    if '$ref' in schema:
        return schemas.get(schema['$ref'].rsplit('/', 1)[-1], {})
    return schema


def example(schema, schemas, depth=0):
    if depth > 5:
        return '<按字段说明填写>'
    schema = resolve(schema, schemas)
    if 'example' in schema:
        return schema['example']
    if 'default' in schema and schema['default'] is not None:
        return schema['default']
    if schema.get('enum'):
        return schema['enum'][0]
    for union in ('anyOf', 'oneOf', 'allOf'):
        if schema.get(union):
            return example(next((s for s in schema[union] if s.get('type') != 'null'), schema[union][0]), schemas, depth + 1)
    kind = schema.get('type')
    if kind == 'object' or 'properties' in schema:
        required = set(schema.get('required', []))
        return {name: example(child, schemas, depth + 1) for name, child in schema.get('properties', {}).items() if name in required}
    if kind == 'array':
        return [example(schema.get('items', {}), schemas, depth + 1)]
    if kind == 'boolean':
        return False
    if kind in ('integer', 'number'):
        return schema.get('minimum', 1)
    return '<' + schema.get('title', '填写值') + '>'


def operation_doc(path, method, operation, schemas, group):
    params = operation.get('parameters', [])
    url = re.sub(r'\{([^}]+)\}', lambda match: '<' + match[1] + '>', path)
    query = [param for param in params if param['in'] == 'query' and param.get('required')]
    if query:
        url += '?' + '&'.join(param['name'] + '=<填写值>' for param in query)
    curl = [f'curl --request {method.upper()} "$YAI_BASE_URL{url}"']
    token_exchange = path == '/api/platform/v1/token'
    if group == 'models':
        auth = '控制台登录会话；平台所属人可修改，共享使用者只能查看获准内容。写请求需要 CSRF。'
        curl += ['  --cookie "$YAI_COOKIE_JAR"']
        if method != 'get':
            curl += ['  --header "Origin: $YAI_BASE_URL"', '  --header "X-CSRF-Token: $YAI_CSRF_TOKEN"']
    elif group == 'platform':
        auth = '使用平台长期密钥交换短令牌。' if token_exchange else 'Bearer 平台短令牌；同时校验凭据、所属账号、空间及资源的当前权限。'
        if not token_exchange:
            curl += ['  --header "Authorization: Bearer $YAI_ACCESS_TOKEN"']
    else:
        auth = 'Bearer 应用客户端密钥及固定发布版本；需要对应 scope、应用和外部用户范围。'
        curl += ['  --header "Authorization: Bearer $YAI_APP_KEY"', '  --header "X-Application-Version: $YAI_APP_VERSION"', '  --header "X-External-User: <外部用户标识>"']
    for param in params:
        if param['in'] == 'header' and param.get('required') and param['name'].lower() not in {'authorization', 'x-application-version', 'x-external-user'}:
            curl += [f'  --header "{param["name"]}: <填写值>"']
    content = operation.get('requestBody', {}).get('content', {})
    body = None
    if 'application/json' in content:
        body = example(content['application/json'].get('schema', {}), schemas)
        if group == 'applications' and isinstance(body, dict) and 'user' in body:
            body['user'] = '<外部用户标识>'
        rendered = json.dumps(body, ensure_ascii=False, indent=2).replace("'", "'\\''")
        curl += ["  --header 'Content-Type: application/json'", "  --data '" + rendered + "'"]
    elif 'multipart/form-data' in content:
        schema = resolve(content['multipart/form-data'].get('schema', {}), schemas)
        for name, field in schema.get('properties', {}).items():
            field = resolve(field, schemas)
            value = '@./example.pdf' if field.get('format') == 'binary' else '<填写值>'
            curl += [f'  --form "{name}={value}"']
    elif content:
        media = next(iter(content))
        curl += [f"  --header 'Content-Type: {media}'", '  --data-binary @./request-body.bin']
    logic = ['按下方参数填写路径、查询参数与请求体。', auth,
             '仅有文档阅读权限不代表可以执行接口，业务接口仍独立校验权限。']
    if group == 'applications':
        logic.append('X-External-User 填写稳定的外部用户标识；后续查询沿用同一标识，请求体若有 user 必须与它一致。')
    if method != 'get':
        logic.append('修改、删除或执行前核对目标；不要在结果不明时自动重复提交。')
    if any(p['name'].lower() == 'if-match' for p in params):
        logic.append('先读取目标取得最新 ETag，再作为 If-Match 提交；409/412 时重新读取并确认修改。')
    if '202' in operation.get('responses', {}):
        logic.append('202 表示已受理，保存返回的任务标识并查询同一任务，不等于已经执行成功。')
    return {'id': method.upper() + ' ' + path, 'group': group, 'method': method.upper(), 'path': path,
            'purpose': operation.get('summary') or operation.get('operationId', path),
            'description': operation.get('description', ''), 'logic': logic, 'authorization': auth,
            'parameters': params, 'request_body': content, 'request_example': body,
            'responses': operation.get('responses', {}), 'curl': ' \\\n'.join(curl)}


@router.get('/api-documentation', summary='按阅读权限获取接口文档')
def documents(request: Request, session=Depends(get_session)):
    context = identity(request)
    require_any_permission(context, session, tuple(value[0] for value in GROUPS.values()))
    allowed = {group for group, (permission, _) in GROUPS.items() if permission in context.permissions}
    source = request.app.openapi()
    schemas = source.get('components', {}).get('schemas', {})
    items = []
    for path, operations in source['paths'].items():
        group = group_for(path)
        if group not in allowed:
            continue
        for method, operation in operations.items():
            if method in METHODS:
                items.append(operation_doc(path, method, operation, schemas, group))
    # Only export schema definitions referenced by visible operations.
    from app.platform_contract import references
    visible_schemas = {}
    pending = list(references(items))
    while pending:
        name = pending.pop()
        if name not in visible_schemas and name in schemas:
            visible_schemas[name] = schemas[name]
            pending.extend(references(schemas[name]))
    return JSONResponse({'format_version': 'yai-api-reference-v1',
        'groups': [{'id': key, 'name': value[1], 'permission': value[0]} for key, value in GROUPS.items() if key in allowed],
        'items': sorted(items, key=lambda item: (item['group'], item['path'], item['method'])),
        'schemas': visible_schemas}, headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})
