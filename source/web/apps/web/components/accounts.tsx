'use client';
import {checkedFields,useDraftDialog,useProtectChanges} from './form-guide';
import { menuLabels } from '@/lib/ui-labels';
import { useEffect, useRef, useState } from 'react';
import { App, Button, Collapse, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd';
import { Json, list, send, time } from '@/lib/api';
import { hasPermission } from '@/lib/permissions';
import { formatError, type FormattedError } from '@/lib/errors';
import { useSession } from './auth-gate';
import { newPasswordRules, PASSWORD_MIN_MESSAGE } from '@/lib/password-policy';
import { accountDirectory, roleDirectory, permissionDirectory } from '@/lib/identity-directory';
import AccountDataAccess from './account-data-access';
import {PermissionMatrix} from './permission-matrix';
import type {PermissionItem} from '@/lib/permission-presentation';
import {useLeaveConfirmation} from './workflow-studio/use-leave-confirmation';
import { ErrorBanner, PageTitle } from './shared';
export default function Accounts() {
  const {session,refresh}=useSession();const {message,modal}=App.useApp();const manage=hasPermission(session.user,'accounts.manage');const superAdmin=session.user.role==='super_admin';
  const [directoryReady,setDirectoryReady]=useState(false);const [users,setUsers]=useState<Json[]>([]);const [roles,setRoles]=useState<Json[]>([]);const [catalog,setCatalog]=useState<PermissionItem[]>([]);const [error,setError]=useState<string|FormattedError>('');const [busy,setBusy]=useState(false);
  const [editDirty,setEditDirty]=useState(false);const [editing,setEditing]=useState<Json>();const [open,setOpen]=useState(false);const [passwordOpen,setPasswordOpen]=useState(false);const [secret,setSecret]=useState<{username:string;password:string}>();const [copied,setCopied]=useState(false);
  const [form]=Form.useForm();const [passwordForm]=Form.useForm();const roleIds:string[]=Form.useWatch('role_ids',form)||[];const restrict=Form.useWatch('restrict',form);const selectedRoles=roles.filter(r=>roleIds.includes(r.id)||roleIds.includes(r.key));const superRole=selectedRoles.some(r=>r.base_role==='super_admin');const [dataUser,setDataUser]=useState<Json>();const dirtyRef=useRef(false),busyRef=useRef(false);dirtyRef.current=editDirty;busyRef.current=busy;
  const {guard:closeGuard}=useLeaveConfirmation({dirty:()=>dirtyRef.current,blocked:()=>busyRef.current,container:()=>document.body,show:options=>modal.confirm({...options,title:'账号修改尚未保存',okText:'放弃修改并关闭'}),onError:()=>setError('暂时无法显示关闭提示，请稍后重试。')});
  useProtectChanges(open,()=>dirtyRef.current,closeGuard);
  const passwordDraft=useDraftDialog(passwordOpen,!!busy,'新密码',()=>{setPasswordOpen(false);passwordForm.resetFields();setError('');});
  useProtectChanges(!!secret,()=>true,()=>{modal.info({title:'初始密码只显示这一次',content:'请确认已保存，然后点击“已保存，关闭”。'});return false;});
  async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError(formatError(e));}finally{setBusy(false);}}
  async function load(){setDirectoryReady(false);if(!manage)return;const [u,r,p]=await Promise.all([list('/users'),list('/roles'),list('/permissions')]);const validRoles=roleDirectory(r);const validUsers=accountDirectory(u,validRoles);const validCatalog=permissionDirectory(p) as PermissionItem[];setUsers(validUsers);setRoles(validRoles);setCatalog(validCatalog);setDirectoryReady(true);}
  useEffect(()=>{void act(load);const changed=()=>void act(load);window.addEventListener('zhangpu:data-policy-changed',changed);return()=>{setSecret(undefined);window.removeEventListener('zhangpu:data-policy-changed',changed);};},[]);
  function edit(user?:Json){setError('');setEditDirty(false);setEditing(user);form.resetFields();form.setFieldsValue(user?{display_name:user.display_name,department_id:user.department_id,company_id:user.company_id,active:user.active,role_ids:user.role_ids,restrict:user.permission_overrides!=null,permissions:user.permission_overrides||[]}:{role_ids:[roles.find(r=>r.key==='member')?.id||'member'],restrict:false,permissions:[]});setOpen(true);}
  async function closeEditor(){if(await closeGuard()!==true)return;setOpen(false);setEditDirty(false);form.resetFields();}
  function reveal(username:string,result:Json){if(typeof result.initial_password!=='string')throw Error('服务未返回初始密码，请刷新账号状态后重试。');setCopied(false);setSecret({username,password:result.initial_password});}
  const allowed=catalog.filter(p=>(superAdmin||hasPermission(session.user,p.key))&&(!selectedRoles.length||selectedRoles.some(r=>r.permissions?.includes(p.key))));
  const editable=(u:Json)=>superAdmin||(u.role==='member'&&u.permissions?.every((p:string)=>hasPermission(session.user,p)));
  return <><PageTitle eyebrow="ACCOUNTS & SIGN-IN" title={menuLabels.accounts} description="角色决定可用功能；数据访问范围由资源授权单独控制。"/><ErrorBanner error={error}/>
  <section className="panel"><div className="panel-heading"><h2>{session.user.display_name||session.user.username}</h2><Tag>{session.user.role_name||'当前账号'}</Tag></div><p className="subtle">账号：{session.user.username} · {session.persistent?'当前登录长期有效':`当前登录最晚到 ${time(session.expires_at||undefined)}`}</p><p className="hint">到期或空闲超时后，重新登录即可继续。管理员可在「角色与权限 → 登录有效期」查看规则。</p><Button onClick={()=>{passwordForm.resetFields();setPasswordOpen(true);}}>修改我的密码</Button></section>
  {manage&&<section className="panel"><div className="panel-heading"><h2>账号管理</h2><Button type="primary" disabled={!directoryReady} onClick={()=>edit()}>创建账号</Button></div><Table<Json> rowKey="id" loading={busy} dataSource={users} scroll={{x:650}} columns={[{title:'账号',dataIndex:'username'},{title:'显示名称',dataIndex:'display_name'},{title:'角色',render:(_,u)=>(u.role_ids||[]).map((id:string)=>roles.find(role=>role.id===id||role.key===id)?.name).filter(Boolean).join('、')||u.role_name||({super_admin:'超级管理员',admin:'管理员',member:'普通用户'} as Record<string,string>)[u.role]||'待确认'},{title:'状态',render:(_,u)=><Space><Tag>{u.active===false?'已停用':'启用'}</Tag>{u.must_change_password&&<Tag color="warning">待修改初始密码</Tag>}</Space>},{title:'操作',render:(_,u)=><Space><Button size="small" disabled={!directoryReady||!editable(u)} onClick={()=>edit(u)}>编辑</Button><Button size="small" onClick={()=>setDataUser(u)}>数据授权</Button><Popconfirm title="重设后旧密码立即失效，这个账号需要用新密码重新登录。确认重设吗？" onConfirm={()=>act(async()=>{const result=await send(`/users/${u.id}/reset-password`,{});reveal(u.username,result);await load();})}><Button size="small" disabled={!directoryReady||!editable(u)}>重设密码</Button></Popconfirm></Space>}]} /></section>}
  <Modal className="permission-editor-modal" centered width="min(760px,calc(100vw - 24px))" okText="保存配置" cancelText="取消" forceRender maskClosable={false} title={editing?'编辑账号':'创建账号'} open={open} confirmLoading={busy} okButtonProps={{disabled:!directoryReady}} onCancel={closeEditor} onOk={()=>void act(async()=>{if(!directoryReady)throw Error('权限资料尚未重新读取，当前修改不能提交。');await checkedFields(form);const v=form.getFieldsValue(true);const payload={...(!editing?{username:v.username}:{}),display_name:v.display_name,role_ids:v.role_ids,department_id:v.department_id||null,company_id:v.company_id||null,permissions:superRole?null:v.restrict?v.permissions||[]:null,...(editing?{active:v.active}:{})};const result=await send(editing?`/users/${editing.id}`:'/users',payload,editing?'PATCH':'POST');setOpen(false);setEditDirty(false);form.resetFields();if(!editing)reveal(v.username,result);await load();window.dispatchEvent(new Event('zhangpu:data-policy-changed'));if(editing)void message.success('账号已保存。');})}>
    <ErrorBanner error={error}/><Form form={form} layout="vertical" onValuesChange={()=>setEditDirty(true)}>{!editing&&<Form.Item name="username" label="账号" rules={[{required:true,whitespace:true,message:'请输入账号'},{min:3,max:64,message:'账号需要 3 至 64 个字符'}]}><Input autoComplete="off" placeholder="登录时使用的账号，例如 caiwu01"/></Form.Item>}
    <Form.Item name="display_name" label="显示名称"><Input maxLength={100} placeholder="其他成员看到的名字（可选）"/></Form.Item>
    <details key={editing?.id||'create'} className="hint"><summary>按部门或公司限制数据时填写（可选）</summary>
      <p>请使用和数据表一致的编号。没有按部门或公司区分数据时，可以留空。</p>
      <div className="field-grid"><Form.Item name="department_id" label="部门编号"><Input maxLength={100}/></Form.Item>
        <Form.Item name="company_id" label="公司编号"><Input maxLength={100}/></Form.Item></div>
    </details><Form.Item name="role_ids" label="角色（可多选）" rules={[{required:true,message:'请选择角色'}]} extra="最多 8 个。角色决定能打开哪些页面和执行哪些操作，资料范围另在“数据授权”中设置。">
      <Select mode="multiple" showSearch optionFilterProp="label" maxCount={8} options={roles.map(r=>({value:r.id,label:r.name}))}
        onChange={(ids:string[])=>{
          const chosen=roles.filter(r=>ids.includes(r.id)||ids.includes(r.key));
          const previous:string[]=form.getFieldValue('permissions')||[];
          const kept=previous.filter(key=>chosen.some(role=>role.permissions?.includes(key)));
          if(kept.length!==previous.length){
            form.setFieldValue('permissions',kept);
            if(restrict)void message.info('有些功能不在新角色范围内，请在保存前核对单独限制。');
          }
        }}/>
    </Form.Item>
    {superRole&&<p role="status" className="hint">超级管理员拥有全部管理权限。请确认这个账号确实需要管理整个系统。</p>}{editing&&<Form.Item name="active" label="状态" valuePropName="checked"><Switch checkedChildren="启用" unCheckedChildren="停用并结束会话"/></Form.Item>}
    {!superRole&&<Collapse key={editing?.id||'create'} defaultActiveKey={editing?.permission_overrides!=null?['limits']:[]} items={[{key:'limits',label:'单独限制此账号的功能（可选）',children:<><Form.Item name="restrict" valuePropName="checked" label="单独限制"><Switch/></Form.Item><p className="hint">通常保持关闭，沿用角色权限。打开后只保留下方勾选的功能。</p><Form.Item noStyle shouldUpdate>{({getFieldValue})=>restrict&&!(getFieldValue('permissions')||[]).length?<p role="alert">还没有勾选功能。直接保存将关闭此账号的所有功能权限。</p>:null}</Form.Item>
      {restrict&&<Form.Item name="permissions"><PermissionMatrix catalog={catalog} grantable={allowed}/></Form.Item>}</>}]} />}</Form>{!editing&&<p className="hint">系统将生成初始密码，仅显示一次。新用户登录后须先修改密码。</p>}
  </Modal>
  <AccountDataAccess enabled={directoryReady} user={dataUser} users={users} roles={roles} onClose={()=>setDataUser(undefined)}/>
  <Modal title="请保存初始密码" maskClosable={false} keyboard={false} closable={false} open={!!secret} destroyOnHidden footer={<Button type="primary" onClick={()=>setSecret(undefined)}>已保存，关闭</Button>} onCancel={()=>setSecret(undefined)}><p>账号：{secret?.username}</p><p>初始密码仅在此显示一次，关闭后不再展示。该账号首次登录时需要修改密码。</p><Input.Password readOnly autoComplete="off" aria-label="一次性初始密码" value={secret?.password||''}/><Button style={{marginTop:12}} onClick={()=>void act(async()=>{if(secret){try{await navigator.clipboard.writeText(secret.password);setCopied(true);}catch{modal.warning({title:'无法自动复制',content:'请在初始密码框中手动复制并妥善保存。'});}}})}>{copied?'已复制':'复制初始密码'}</Button></Modal>
  <Modal forceRender maskClosable={false} okText="保存新密码" title="修改我的密码" open={passwordOpen} confirmLoading={busy} onCancel={passwordDraft.close} onOk={()=>void act(async()=>{const v=await checkedFields(passwordForm);await send('/auth/password',{current_password:v.current_password,new_password:v.new_password});passwordForm.resetFields();setPasswordOpen(false);await refresh();})}><ErrorBanner error={error}/><Form onValuesChange={passwordDraft.mark} form={passwordForm} layout="vertical"><Form.Item name="current_password" label="当前密码" rules={[{required:true,message:'请输入当前密码'}]}><Input.Password autoComplete="current-password"/></Form.Item><Form.Item name="new_password" label="新密码" extra={PASSWORD_MIN_MESSAGE} rules={newPasswordRules}><Input.Password autoComplete="new-password"/></Form.Item>
        <Form.Item name="confirmation" label="再次输入新密码" dependencies={['new_password']} rules={[
          {required:true,message:'请再次输入新密码'},
          ({getFieldValue})=>({validator:(_,value)=>!value||value===getFieldValue('new_password')?Promise.resolve():Promise.reject(Error('两次新密码不一致，请重新输入。'))})
        ]}><Input.Password autoComplete="new-password"/></Form.Item></Form></Modal></>;
}
