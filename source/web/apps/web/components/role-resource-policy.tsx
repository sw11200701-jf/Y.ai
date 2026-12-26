'use client';
import {checkedFields,useDraftDialog} from './form-guide';
import {useEffect,useState} from 'react';
import {App,Checkbox,Form,Modal,Select} from 'antd';
import {Json,request,send} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {useSession} from './auth-gate';
import {ErrorBanner} from './shared';
import {accessOptions,ResourceRules} from './platform-access';
export default function RoleResourcePolicy({role,onClose,workspaceId}:{role?:Json;onClose:()=>void;workspaceId?:string}){
 const {session}=useSession();const base=workspaceId?`/platform/spaces/${workspaceId}/roles`:'/roles';const {modal}=App.useApp();const [form]=Form.useForm();const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[revision,setRevision]=useState(0),[error,setError]=useState<string|FormattedError>('');
  const policyDraft=useDraftDialog(!!role,!!busy,'资源范围',onClose);
 useEffect(()=>{let alive=true;setReady(false);setError('');if(role)void request(`${base}/${role.id}/resource-policy`).then(value=>{if(alive){form.setFieldsValue(value);setRevision(value.revision);setReady(true);}}).catch(e=>{if(alive)setError(formatError(e));});return()=>{alive=false;form.resetFields();};},[role?.id,workspaceId]);
 return <Modal open={!!role} title={`${role?.name||''} · 资源范围`} width={920} maskClosable={false} confirmLoading={busy} okButtonProps={{disabled:!ready}} onCancel={policyDraft.close} onOk={()=>modal.confirm({title:'确认修改资源范围？',content:'保存后，使用该角色的成员能查看和运行的内容会立即变化。',okText:'确认保存',cancelText:'继续检查',onOk:async()=>{setBusy(true);setError('');try{const value=await checkedFields(form);await send(`${base}/${role!.id}/resource-policy`,{...value,expected_revision:revision},'PUT');window.dispatchEvent(new Event('zhangpu:data-policy-changed'));onClose();}catch(e){setError(formatError(e));}finally{setBusy(false);}}})}><ErrorBanner error={error}/><Form onValuesChange={policyDraft.mark} form={form} layout="vertical"><div className="field-grid"><Form.Item name="owned_access" label="自己拥有的资源"><Select options={accessOptions}/></Form.Item><Form.Item name="owned_execute" valuePropName="checked" label="能否运行自己的资源"><Checkbox>允许执行</Checkbox></Form.Item></div><div className="field-grid"><Form.Item name="workspace_access" label="当前空间中的资源"><Select options={accessOptions}/></Form.Item><Form.Item name="workspace_execute" valuePropName="checked" label="能否运行空间资源"><Checkbox>允许执行</Checkbox></Form.Item></div><p>选择“目录可见”时只能看名称、编号和状态。要让成员运行，还需在角色功能里打开“资源执行”。</p><ResourceRules name={['resources']} workspaceId={workspaceId||session.user.workspace_id}/></Form></Modal>;
}
