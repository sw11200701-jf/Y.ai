"""Check scoped provenance access and query counts on an isolated database."""
import json, os, secrets, sys, tempfile
from pathlib import Path
if __name__ != '__main__':
    raise ImportError('Run in isolation')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'source/api/services/api'))
work=tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.update(FINANCE_DATA_DIR=work.name, FINANCE_DEVELOPMENT_HTTP='true',
                  FINANCE_ALLOWED_WEB_ORIGINS='http://127.0.0.1:3271')
os.environ.pop('DATABASE_URL',None)
from unittest.mock import patch
from sqlalchemy import event, select
from platform_api_smoke import app, ORIGIN, TestClient, post, body
from app.auth import context_for
from app.auth_models import User,AuthSession
from app.db import Resource,SessionLocal,engine,utc_now
from app.data_models import DataDerivation,DataResourceLink
from app import data_access as da
from app.errors import AppError

with TestClient(app,base_url=ORIGIN,client=('127.0.0.1',53000)) as owner:
    user=body(post(owner,'/auth/setup',{'username':'source_lead','password':secrets.token_urlsafe(23)+'Qn7!'}),201)['user']
    with SessionLocal() as session:
        subject=session.get(User,user['id'])
        login=session.scalar(select(AuthSession).where(AuthSession.user_id==subject.id))
        ctx=context_for(subject,login,session)
        def item(kind,ident,owner_id):
            row=Resource(kind=kind,resource_id=ident,owner_id=owner_id,tenant_id=ctx.tenant_id,
                         workspace_id=ctx.workspace_id,payload=json.dumps({'id':ident,'status':'published'}),
                         created_at=utc_now(),updated_at=utc_now())
            session.add(row);session.flush()
            return row
        resource=item('run','run_batch',subject.id)
        root=item('knowledge_base','kb_a','another')
        children=[];bindings=[]
        rev=da.policy_version(session,ctx)
        for n in range(56):
            source=item('knowledge_document','doc_'+str(n),'another')
            binding=DataDerivation(resource_pk=resource.id,source_pk=source.id,actor_id=subject.id,
                                   policy_revision=rev,required_action='use' if n%2 else 'export_detail')
            session.add_all([DataResourceLink(resource_pk=source.id,parent_pk=root.id),binding])
            children.append(source);bindings.append(binding)
        session.commit()
        def check():
            da.require_derivation_access(session=session,context=ctx,kind='run',resource_id='run_batch')
        stats=[]
        def count(conn,cursor,stmt,params,context,executemany):stats.append(1)
        event.listen(engine,'before_cursor_execute',count)
        check()
        event.remove(engine,'before_cursor_execute',count)
        print('FRESH_CHECK',len(bindings),'sources',len(stats),'SQL statements')
        assert len(stats)<55
        with patch.object(da,'_bound_rows',return_value=None):check()
        def rejected():
            try:check()
            except AppError as exc:
                assert exc.code in ('DATA_POLICY_INVALID','NOT_FOUND','INVALID_DATA_ACTION','SESSION_REVOKED'),exc.code
                return exc.code
            raise AssertionError('unexpected allow')
        def mutate(obj,attr,value):
            old=getattr(obj,attr)
            setattr(obj,attr,value);session.commit()
            a=rejected()
            with patch.object(da,'_bound_rows',return_value=None):
                b=rejected()
            assert a==b,(attr,a,b)
            setattr(obj,attr,old);session.commit()
            check()
        mutate(root,'payload','{"status":"archived"}')
        mutate(children[28],'payload','{"status":"disabled"}')
        mutate(children[2],'workspace_id','foreign_space')
        mutate(root,'tenant_id','other_tenant')
        mutate(bindings[14],'actor_id','other')
        mutate(bindings[9],'required_action','bad')
        mutate(bindings[-1],'policy_revision',rev+1)
        mutate(login,'revoked',True)
        link=session.get(DataResourceLink,children[0].id)
        mutate(link,'parent_pk',children[0].id)
        mutate(link,'parent_pk',9999999)
        for p in ['platform','service']:
            assert da._bound_rows(session,ctx.model_copy(update={'principal_type':p}),subject,bindings,rev) is None
        old=subject.role_id
        subject.role='member';subject.role_id=None;session.commit()
        assert da._bound_rows(session,ctx,subject,bindings,rev) is None
        rejected()
        subject.role='super_admin';subject.role_id=old;session.commit()
        check()
        with patch.object(da,'policy_version',side_effect=[rev,rev+1]):rejected()
        print('BATCH_SOURCE_GUARDS_OK')
engine.dispose();work.cleanup()
