"""Isolated web and API history checks. Run this file directly with the API virtual environment."""
from pathlib import Path
import sys,os,tempfile,time,secrets
if __name__ != "__main__":
    raise ImportError("This isolated test must run in its own process")
project=Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else project/'source/api/services/api'
tmp=tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.update(FINANCE_DATA_DIR=tmp.name,FINANCE_DEVELOPMENT_HTTP="true",FINANCE_ALLOWED_WEB_ORIGINS="http://127.0.0.1:3271",FINANCE_APPLICATION_API_ENABLED='true')
os.environ.pop('DATABASE_URL',None)
sys.path[:0]=[str(target),str(project/'tests')]
from platform_api_smoke import TestClient,app,ORIGIN,post,body,WORKFLOW,token,key,PREFIX
from app.db import SessionLocal,Resource
from app.auth_models import User
from app.execution.models import ExecutionRun
from sqlalchemy import select
from contextlib import closing
from app.settings import settings
assert settings.data_dir.resolve()==Path(tmp.name).resolve()
assert tmp.name in settings.database_url or settings.data_dir.as_posix() in settings.database_url
with TestClient(app,base_url=ORIGIN,client=('127.0.0.1',53000)) as owner,closing(TestClient(app,base_url=ORIGIN)) as client:
 user=body(post(owner,'/auth/setup',{'username':'test_admin','password':secrets.token_urlsafe(18)+'@X9'}),201)['user']
 space=user['workspace_id']
 auth=lambda: {'Authorization':'Bearer '+token(client,key(owner,space,access='write',execute=True,all_resources=True,allow_create=True))}
 headers=auth()
 def call(method,path,expected=200,**kw):
  res=client.request(method,PREFIX+'/spaces/'+space+path,headers={**headers,**kw.pop('headers',{})},**kw)
  assert res.status_code==expected,(path,res.status_code,res.text[:250])
  return res.json()
 flow=body(post(owner,'/workflows',{**WORKFLOW,'nodes':[{'id':'start','type':'trigger_mixed'},WORKFLOW['nodes'][1]]}),201)
 pub=body(post(owner,'/platform/assets/workflow/'+flow['id']+'/api/publish',{}),201)
 docs=[call('POST','/attachments',201,files={'file':('offer.txt',('Synthetic '+str(i)).encode(),'text/plain')})['id'] for i in range(3)]
 rid=call('POST','/publications/'+pub['id']+'/invoke',202,headers={'Idempotency-Key':'history-test'},json={'message':{'type':'mixed','text':'Review','attachment_ids':docs}})['run_id']
 for n in range(150):
  result=call('GET','/runs/'+rid)
  if result['status']=='succeeded':break
  time.sleep(.08)
 assert result['status']=='succeeded',result
 call('GET','/runs/'+rid,404,headers=auth())
 print('KEY_ISOLATION_OK')
 path='/api/v1/runs/'+rid
 def verify():
  assert rid in [r['id'] for r in body(owner.get('/api/v1/runs?workflow_id='+flow['id']),200)['items']]
  for suffix in ('','/events?overview=true','/trace','/artifacts'):
   value=body(owner.get(path+suffix),200)
   if suffix=='':assert value['id']==rid and not value['capabilities']['can_resume']
   if suffix=='/trace':assert len(value['items'])>=2
 verify()
 print('ADMIN_HISTORY_OK')
 with SessionLocal() as s:
  u=s.get(User,user['id']);initial_role_id=u.role_id
  u.role='member';u.role_id=None;s.commit()
 verify()
 print('KEY_OWNER_HISTORY_OK')
 with SessionLocal() as s:
  u=s.get(User,user['id']);u.role='super_admin';u.role_id=initial_role_id;s.commit()
 with SessionLocal() as s:
  import json
  from app.auth_models import AccessRole
  from app.rbac import ALL
  u=s.get(User,user['id'])
  assert u.role=='super_admin'
  role=s.scalar(select(AccessRole).where(AccessRole.key=='super_admin'))
  role.permissions='[]'
  w=s.scalar(select(Resource).where(Resource.kind=='workflow',Resource.resource_id==flow['id']))
  w.owner_id='someone-else'
  s.commit()
 w=body(owner.get('/api/v1/workflows/'+flow['id']),200)
 assert all(w['access'][f] for f in ['view','read','edit','execute']),w['access']
 verify()
 print('NO_CONFIG_FULL_ROLE_OK')
 with SessionLocal() as s:
  from app.data_models import DataPolicyState
  row=s.scalar(select(Resource).where(Resource.kind=='run',Resource.resource_id==rid))
  policy=s.get(DataPolicyState,(row.tenant_id,space))
  if policy:policy.revision+=1
  else:s.add(DataPolicyState(tenant_id=row.tenant_id,workspace_id=space,revision=99))
  row.owner_id='other-user';s.commit()
 verify()
 print('OTHER_OWNER_AND_POLICY_CHANGE_OK')
 import hashlib,json
 from app.db import utc_now
 with SessionLocal() as s:
  r=s.scalar(select(Resource).where(Resource.kind=='run',Resource.resource_id==rid))
  data=json.loads(r.payload)
  settings.artifact_dir.mkdir(parents=True,exist_ok=True)
  f=settings.artifact_dir/'test.txt';f.write_bytes(b'OK')
  for kind,doc in [('artifact',{'id':'art_15','run_id':rid,'path':str(f),'dataset_id':'ds_15','filename':'test.txt','sha256':hashlib.sha256(b'OK').hexdigest()}),('dataset',{'id':'ds_15','rows':[]})]:
   s.add(Resource(kind=kind,resource_id=doc['id'],owner_id=r.owner_id,tenant_id=r.tenant_id,workspace_id=r.workspace_id,payload=json.dumps(doc),created_at=utc_now(),updated_at=utc_now()))
  data.update(dataset_id='ds_15',artifact_ids=['art_15'])
  r.payload=json.dumps(data);s.commit()
 assert body(owner.get('/api/v1/datasets/ds_15'),200)['id']=='ds_15'
 assert 'path' not in body(owner.get(path+'/artifacts'),200)['items'][0]
 assert owner.get('/api/v1/artifacts/art_15/download').content==b'OK'
 f.write_bytes(b'changed')
 assert owner.get('/api/v1/artifacts/art_15/download').status_code==409
 print('DOWNLOAD_AND_TAMPER_CHECK_OK')
 with SessionLocal() as s:
  e=s.get(ExecutionRun,rid);e.workspace_id='different';s.commit()
 for suffix in ('','/events','/trace','/artifacts'):assert owner.get(path+suffix).status_code==404
 print('CROSS_SPACE_DENIED_OK')
 with SessionLocal() as s:
  e=s.get(ExecutionRun,rid);e.workspace_id=space
  u=s.get(User,user['id']);u.role='member';u.role_id=None;s.commit()
 assert owner.get(path).status_code in (401,403,404)
 print('DOWNGRADE_DENIED_OK')
from app.db import engine
engine.dispose()
tmp.cleanup()
