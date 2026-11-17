"""Run with a fresh FINANCE_DATA_DIR. No provider traffic or paid inference."""
from contextlib import closing
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import select
from app.auth import password_hash
from app.auth_models import User, AccessRole
from app.db import Resource, SessionLocal, utc_now
from app.errors import AppError
from app.main import app
from app.secrets import read_secret, store_secret
from model_network_smoke import ORIGIN, body, post
from slicing_model_approvals_smoke import request


def stored(identifier):
    with SessionLocal() as session:
        return json.loads(session.scalar(select(Resource).where(Resource.kind == 'model_provider', Resource.resource_id == identifier)).payload)


def check():
    assert os.environ.get('FINANCE_DATA_DIR')
    with TestClient(app, base_url=ORIGIN, client=('127.0.0.1', 53000)) as owner:
        user = body(post(owner, '/auth/setup', {'username': 'owner', 'password': 'ApprovalFixture!729'}), 201)['user']
        p = request(owner, 'POST', '/model-providers', {'name': 'Fixture', 'base_url': 'https://example.invalid/v1',
            'auth_type': 'api_key', 'api_key': 'synthetic-credential-FIRST'}, 201)
        path = '/model-providers/' + p['id']
        first = stored(p['id'])['secret_ref']
        configured = request(owner, 'POST', path + '/models', {'name': 'Fixture model', 'model_name': 'fixture'}, 201)
        original_version = configured['config_version']
        assert p['credential']['version'] == 1 and p['credential']['hint'].endswith('IRST')
        assert 'synthetic-credential' not in json.dumps(p)
        p = request(owner, 'PATCH', path, {'expected_revision': p['revision'], 'api_key': 'synthetic-credential-SECOND'})
        second = stored(p['id'])['secret_ref']
        assert p['credential']['version'] == 2 and p['credential']['cleanup_status'] == 'removed'
        assert read_secret(first) is None and read_secret(second) == 'synthetic-credential-SECOND'
        assert request(owner, 'GET', '/models/' + configured['id'])['config_version'] == original_version
        p = request(owner, 'PATCH', path, {'expected_revision': p['revision'], 'api_key': 'synthetic-credential-SECOND'})
        assert p['credential']['version'] == 2 and p['credential']['last_operation'] == 'unchanged'
        request(owner, 'PATCH', path, {'expected_revision': 1, 'api_key': 'synthetic-stale-secret'}, 409)
        assert stored(p['id'])['secret_ref'] == second
        with patch('app.secrets.delete_secret', side_effect=OSError('SYNTHETIC_VAULT_FAILURE')):
            p = request(owner, 'PATCH', path, {'expected_revision': p['revision'], 'api_key': 'synthetic-credential-THIRD'})
        assert p['credential']['cleanup_status'] == 'pending' and read_secret(second) is not None
        third = stored(p['id'])['secret_ref']
        assert third != second
        p = request(owner, 'POST', path + '/cleanup-credentials', {})
        assert p['credential']['cleanup_status'] == 'removed' and read_secret(second) is None
        created = []
        def capture(ref, value):
            created.append(ref); store_secret(ref, value)
        with patch('app.secrets.store_secret', side_effect=capture), patch('app.model_catalog.service.replace', side_effect=AppError('SYNTHETIC_SAVE_FAILED', '保存失败', 503)):
            request(owner, 'PATCH', path, {'expected_revision': p['revision'], 'api_key': 'synthetic-credential-FAILED'}, 503)
        assert len(created) == 1 and read_secret(created[0]) is None and stored(p['id'])['secret_ref'] == third

        docs = request(owner, 'GET', '/api-documentation')
        assert {g['id'] for g in docs['groups']} == {'platform', 'models', 'applications'}
        assert len(docs['items']) > 50
        assert all({'path', 'method', 'purpose', 'logic', 'authorization', 'parameters', 'responses', 'curl'} <= set(item) for item in docs['items'])
        assert any('/knowledge/' in item['path'] or '/knowledge-bases' in item['path'] for item in docs['items'])
        assert 'synthetic-credential' not in json.dumps(docs)
        with SessionLocal.begin() as session:
            session.add(AccessRole(id='docs_role', key='docs_fixture', tenant_id=user['tenant_id'], workspace_id=user['workspace_id'],
                name='Model docs only', base_role='member', permissions=json.dumps(['page.workbench', 'api.docs.models']),
                builtin=False, created_at=utc_now(), updated_at=utc_now()))
            for name, role in [('reader', 'docs_role'), ('no_docs', None)]:
                session.add(User(id=name, username=name, display_name=name, password_hash=password_hash('ApprovalFixture!729'),
                    tenant_id=user['tenant_id'], workspace_id=user['workspace_id'], role='member', role_id=role, active=True,
                    allowed_entities='[]', created_at=utc_now(), must_change_password=False))
        with closing(TestClient(app, base_url=ORIGIN, client=('127.0.0.1', 53001))) as reader:
            request(reader, 'GET', '/api-documentation', status=401)
            body(post(reader, '/auth/login', {'username': 'reader', 'password': 'ApprovalFixture!729'}), 200)
            restricted = request(reader, 'GET', '/api-documentation')
            assert {item['group'] for item in restricted['items']} == {'models'}
            assert reader.get('/openapi.json').status_code == 403
            visible = request(reader, 'GET', path)
            assert visible['credential']['hint'] is None and visible['credential']['identifier'] is None
            request(reader, 'POST', path + '/cleanup-credentials', {}, 404)
            request(reader, 'POST', path + '/discover-models', {}, 404)
        with closing(TestClient(app, base_url=ORIGIN, client=('127.0.0.1', 53002))) as denied:
            body(post(denied, '/auth/login', {'username': 'no_docs', 'password': 'ApprovalFixture!729'}), 200)
            request(denied, 'GET', '/api-documentation', status=403)
        p = request(owner, 'PATCH', path, {'expected_revision': p['revision'], 'clear_api_key': True, 'enabled': False})
        assert not p['has_key'] and read_secret(third) is None and p['credential']['cleanup_status'] == 'removed'
        # A real loopback HTTP exchange verifies the outgoing credential and model parsing.
        received = []
        class Handler(BaseHTTPRequestHandler):
            status = 200
            def log_message(self, *args):
                pass
            def do_GET(self):
                received.append(self.headers.get('Authorization'))
                self.send_response(self.status); self.send_header('Content-Type', 'application/json'); self.end_headers()
                self.wfile.write(json.dumps({'data': [{'id': 'fixture-a'}, {'id': 'fixture-a'}, {'id': 'fixture-b'}, {'id': 123}]}).encode())
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            local = request(owner, 'POST', '/model-providers', {'name': 'Local directory', 'base_url': f'http://127.0.0.1:{server.server_port}/v1',
                'allow_private_network': True, 'auth_type': 'api_key', 'api_key': 'synthetic-list-key-OLD'}, 201)
            local_path = '/model-providers/' + local['id']
            local = request(owner, 'PATCH', local_path, {'expected_revision': local['revision'], 'api_key': 'synthetic-list-key-NEW'})
            directory = request(owner, 'POST', local_path + '/discover-models', {})
            assert directory['items'] == [{'id': 'fixture-a'}, {'id': 'fixture-b'}]
            assert directory['credential_version'] == 2 and received[-1] == 'Bearer synthetic-list-key-NEW'
            assert not directory['automatic_import'] and not directory['inference_verified']
            Handler.status = 404
            unsupported = request(owner, 'POST', local_path + '/discover-models', {})
            assert unsupported['items'] == [] and unsupported['model_listing_supported'] is False
            Handler.status = 401
            request(owner, 'POST', local_path + '/discover-models', {}, 502)
        finally:
            server.shutdown(); server.server_close(); thread.join(3)
        code = "from app.secrets import store_secret; import sys; [store_secret('qa-process-'+sys.argv[1]+'-'+str(i),'synthetic') for i in range(8)]"
        workers = [subprocess.Popen([sys.executable, '-c', code, str(i)], stdout=subprocess.PIPE, stderr=subprocess.PIPE) for i in range(3)]
        assert all(worker.communicate(timeout=30) is not None and worker.returncode == 0 for worker in workers)
        assert all(read_secret(f'qa-process-{i}-{j}') == 'synthetic' for i in range(3) for j in range(8))
    print('PASS credential rotation, vault failure/retry, failed-save cleanup, stale update, private metadata, scoped docs and clear')


if __name__ == '__main__':
    check()
