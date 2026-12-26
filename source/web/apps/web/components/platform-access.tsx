'use client';
import {checkedFields,useDraftDialog,useProtectChanges} from './form-guide';
import {useEffect,useState} from 'react';
import {App,Button,Checkbox,Form,Input,Modal,Popconfirm,Radio,Select,Space,Table,Tag,Tabs} from 'antd';
import {Json,list,send} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {hasPermission} from '@/lib/permissions';
import {useSession} from './auth-gate';
import {ErrorBanner,PageTitle} from './shared';
import SpaceRoleEditor from './space-role-editor';

function PlatformApiGuide(){
 const {session}=useSession();
 return <section aria-label="平台接口文档">
  <div className="panel-heading"><h2>平台接口文档</h2>{hasPermission(session.user,'api.docs.platform')?<Space wrap><Button href="/?page=api-docs">打开接口文档</Button><Button href="/api/v1/platform/contract">下载 OpenAPI JSON</Button></Space>:<span>完整接口文档需要管理员授予阅读权限。</span>}</div>
  <p>在服务端用平台密钥交换 15 分钟的令牌，再用 Bearer 令牌调用授权空间的接口。</p>
  <ul>
   <li>工作流、Agent · 在资源的「API 接入配置」发布固定版本，调用后使用运行编号查询结果。</li>
   <li>知识库 · 支持上传原件、按业务 ID 同步、编辑切片、发布、检索和导出。覆盖时用读取接口返回的 ETag 校验版本。</li>
   <li>权限 · 检索需要读取授权。维护需要写入授权；上传、新建原件或知识版本还需要允许创建。</li>
  </ul>
 </section>;
}

export const accessOptions=[{value:'none',label:'不可见'},{value:'view',label:'目录可见'},{value:'read',label:'可读取'},{value:'write',label:'可编辑'}];
export const resourceKinds=[['workflow','工作流'],['agent','智能体'],['agent_version','智能体版本'],['knowledge_base','知识库'],['knowledge_document','知识文档'],['knowledge_dataset','知识数据集'],['knowledge_version','知识版本'],['document','文档'],['database','数据库'],['data_table','数据表'],['data_table_version','数据表版本'],['data_file','数据文件'],['attachment','附件'],['plugin_version','插件版本'],['model_configuration','模型配置'],['model_provider','模型服务']].map(([value,label])=>({value,label}));

export function ResourceRules({name,workspaceId,absoluteName=name}:{name:(string|number)[];workspaceId?:string;absoluteName?:(string|number)[]}){
  const form=Form.useFormInstance();
  return <Form.List name={name}>{(fields,{add,remove})=><><Space direction="vertical" style={{width:'100%'}}>{fields.map(field=><Space key={field.key} align="start" wrap><Form.Item name={[field.name,'kind']} rules={[{required:true,message:'请选择类型'}]}><Select aria-label="资源类型" showSearch optionFilterProp="label" placeholder="选择类型" style={{width:150}} options={resourceKinds}
    onChange={()=>form.setFieldValue([...absoluteName,field.name,'resource_id'],undefined)}/></Form.Item><Form.Item noStyle shouldUpdate>{({getFieldValue})=><Form.Item name={[field.name,'resource_id']} rules={[{required:true,message:'请选择资源'}]}><ResourceChoice kind={getFieldValue([...absoluteName,field.name,'kind'])} workspaceId={workspaceId}/></Form.Item>}</Form.Item><Form.Item name={[field.name,'access']}><Select aria-label="资源内容权限" style={{width:120}} options={accessOptions}/></Form.Item><Form.Item name={[field.name,'execute']} valuePropName="checked"><Checkbox>可执行</Checkbox></Form.Item><Button danger onClick={()=>remove(field.name)}>移除</Button></Space>)}</Space><Button onClick={()=>add({access:'view',execute:false})}>添加指定资源</Button></>}</Form.List>;
}
function ResourceChoice({kind,workspaceId,value,onChange}:{kind?:string;workspaceId?:string;value?:string;onChange?:(value:string)=>void}){
 const [items,setItems]=useState<Json[]>([]);const [error,setError]=useState('');
 useEffect(()=>{let alive=true;setItems([]);setError('');if(kind&&workspaceId)void list(`/platform/spaces/${encodeURIComponent(workspaceId)}/resources?kind=${encodeURIComponent(kind)}`).then(v=>{if(alive)setItems(v);}).catch(()=>{if(alive)setError('名单暂不可用，可填写资源编号');});return()=>{alive=false;};},[kind,workspaceId]);
 return <Select aria-label="指定资源" showSearch disabled={!kind||!workspaceId} style={{width:250,maxWidth:'100%'}} value={value} onChange={onChange} optionFilterProp="label" options={[...items.map(item=>({value:item.id,label:`${item.name} · ${item.id}`})),...(value&&!items.some(i=>i.id===value)?[{value,label:value}]:[])]} placeholder={!workspaceId?'请先选择空间':!kind?'请先选择资源类型':error||'搜索并选择资源'} dropdownRender={menu=><>{menu}<Input aria-label="资源ID" placeholder="或填入资源编号后按回车" onPressEnter={event=>{const v=event.currentTarget.value.trim();if(v)onChange?.(v);}}/></>}/>;
}

export default function PlatformAccess({onNavigate}:{onNavigate:(target:string)=>void}){
 const {session}=useSession();const {message}=App.useApp();
 const [source,setSource]=useState<string>();
 const [returnKey,setReturnKey]=useState('');
 useEffect(()=>{
    const query=new URLSearchParams(location.search);
    const kind=query.get('kind'),id=query.get('id'),version=query.get('version');
    if(id&&(kind==='workflow'||kind==='agent')){
      setSource('?'+new URLSearchParams({page:'asset-api',kind,id,...(version?{version}:{}),upload:query.get('upload')==='1'?'1':'0'}));
    }
 },[]);
  const canKeys=['platform.keys.manage','platform.keys.admin'].some(p=>hasPermission(session.user,p));const canSpaces=hasPermission(session.user,'spaces.manage');
 const [keys,setKeys]=useState<Json[]>([]),[spaces,setSpaces]=useState<Json[]>([]),[users,setUsers]=useState<Json[]>([]);
 const [editing,setEditing]=useState<Json>(),[open,setOpen]=useState(false),[secret,setSecret]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|FormattedError>('');
 const [spaceOpen,setSpaceOpen]=useState(false),[memberSpace,setMemberSpace]=useState<Json>(),[members,setMembers]=useState<Json[]>([]),[roles,setRoles]=useState<Json[]>([]);const [form]=Form.useForm(),[spaceForm]=Form.useForm(),[memberForm]=Form.useForm();
  const keyDraft=useDraftDialog(open,!!busy,'密钥授权',()=>{setOpen(false);form.resetFields();setError('');});
  const spaceDraft=useDraftDialog(spaceOpen,!!busy,'空间信息',()=>{setSpaceOpen(false);setError('');});
  const memberDraft=useDraftDialog(!!memberSpace,!!busy,'成员授权',()=>{setMemberSpace(undefined);setError('');});
 useProtectChanges(!!secret,()=>true,()=>{void message.warning('密钥只显示一次，请确认已保存后再关闭。');return false;});
 async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError(formatError(e));}finally{setBusy(false);}}
 async function load(){const [k,s,u]=await Promise.all([canKeys?list('/platform/keys'):[],list('/platform/spaces'),hasPermission(session.user,'accounts.manage')?list('/users'):[]]);setKeys(k);setSpaces(s);setUsers(u);}
 useEffect(()=>{void act(load);return()=>setSecret('');},[]);
 function edit(key?:Json){setError('');setEditing(key);form.resetFields();form.setFieldsValue(key?{name:key.name,spaces:key.spaces,owner_id:key.owner_id}:{spaces:[]});setOpen(true);}
 async function loadMembers(space:Json){const [m,r]=await Promise.all([list(`/platform/spaces/${space.id}/members`),list(`/platform/spaces/${space.id}/roles`)]);setMembers(m);setRoles(r);memberDraft.saved();setMemberSpace(space);memberForm.resetFields();}
 return <><PageTitle eyebrow="PLATFORM API" title="平台 API 与空间" action={source&&<Button onClick={()=>onNavigate(source+(returnKey?'&key='+encodeURIComponent(returnKey):''))}>返回项目的 API 配置</Button>} description="让其他系统使用 Yai 时，给每个系统单独创建密钥。先选工作空间，再选择用途和能访问的资源。"/><ErrorBanner error={error}/><Tabs items={[...(canKeys?[{key:'keys',label:'平台密钥',children:<section className="panel"><div className="panel-heading"><h2>平台密钥</h2><Space><Button onClick={()=>void act(load)}>刷新</Button><Button type="primary" onClick={()=>edit()}>新建密钥</Button></Space></div><Table<Json> rowKey="id" loading={busy} dataSource={keys} columns={[{title:'名称',dataIndex:'name'},{title:'密钥前缀',dataIndex:'prefix'},{title:'空间',render:(_,key)=>key.spaces.map((scope:Json)=><Tag key={scope.workspace_id}>{spaces.find(s=>s.id===scope.workspace_id)?.name||scope.workspace_id}</Tag>)},{title:'状态',render:(_,key)=><Tag>{key.active?'有效':'已撤销'}</Tag>},{title:'操作',render:(_,key)=><Space wrap><Button disabled={!key.active} onClick={()=>edit(key)}>授权配置</Button><Popconfirm title="换新密钥后，旧密钥和令牌会立即失效。请准备好同步更新接入系统。" onConfirm={()=>act(async()=>{const result=await send(`/platform/keys/${key.id}/rotate`,{});setSecret(result.api_key);await load();})}><Button disabled={!key.active}>轮换</Button></Popconfirm><Popconfirm title="确定停用这把密钥吗？正在使用它的系统将无法继续调用。" onConfirm={()=>act(async()=>{await send(`/platform/keys/${key.id}/revoke`,{});await load();})}><Button danger disabled={!key.active}>撤销</Button></Popconfirm></Space>}]} pagination={false}/></section>}]:[]),{key:'spaces',label:'授权空间',children:<section className="panel"><div className="panel-heading"><h2>授权空间</h2>{canSpaces&&<Button onClick={()=>{spaceForm.resetFields();setSpaceOpen(true);}}>创建空间</Button>}</div><Table<Json> rowKey="id" dataSource={spaces} columns={[{title:'名称',dataIndex:'name'},{title:'空间ID',dataIndex:'id'},{title:'操作',render:(_,space)=>space.can_manage&&canSpaces?<Button onClick={()=>void act(()=>loadMembers(space))}>空间成员</Button>:<Tag>已获授权</Tag>}]} pagination={false}/></section>}]} />
 <details className="panel yai-guide"><summary>查看接口说明和调用示例</summary><PlatformApiGuide/></details>
 <Modal title={editing?'修改密钥授权':'新建平台密钥'} open={open} width={920} maskClosable={false} confirmLoading={busy} onCancel={keyDraft.close} onOk={()=>void act(async()=>{const value=await checkedFields(form);const result=await send(editing?`/platform/keys/${editing.id}`:'/platform/keys',{...value,...(editing?{expected_revision:editing.revision}:{})},editing?'PUT':'POST');keyDraft.saved();setOpen(false);form.resetFields();if(result.api_key){setSecret(result.api_key);setReturnKey(result.key?.id||'');}await load();})}><ErrorBanner error={error}/><Form onValuesChange={keyDraft.mark} form={form} layout="vertical">
      <p className="hint">先填接入系统名称，再点“添加授权空间”。只需要使用一个项目时，请选“指定资源”。</p><Form.Item name="name" label="名称" rules={[{required:true,whitespace:true,message:'请输入名称'}]}><Input maxLength={100}/></Form.Item>{hasPermission(session.user,'platform.keys.admin')&&users.length>0&&<Form.Item name="owner_id" label="所属账号"><Select disabled={!!editing} allowClear placeholder="当前账号" showSearch optionFilterProp="label" options={users.filter(u=>u.active&&!u.must_change_password).map(u=>({value:u.id,label:u.display_name||u.username}))}/></Form.Item>}<Form.List name="spaces" rules={[{validator:(_,value)=>value?.length?Promise.resolve():Promise.reject(Error('请至少授权一个空间'))}]}>{(fields,{add,remove},{errors})=><>{fields.map(field=><section className="panel" key={field.key}><Form.Item name={[field.name,'workspace_id']} label="授权空间" rules={[{required:true,message:'请选择空间'}]}>
  <Select showSearch optionFilterProp="label" placeholder="选择工作空间" style={{maxWidth:320,width:'100%'}} options={spaces.map(s=>({value:s.id,label:s.name}))}
        onChange={()=>{
          const path=['spaces',field.name];
          if(form.getFieldValue([...path,'resources'])?.length||form.getFieldValue([...path,'all_resources'])){
            form.setFieldValue([...path,'resources'],[]);
            form.setFieldValue([...path,'all_resources'],false);
            void message.info('空间已更改，请重新选择这个空间的资源。');
          }
        }}/>
 </Form.Item>
 <Form.Item noStyle shouldUpdate>{({getFieldValue})=>{
   const path=['spaces',field.name];
   const scope=getFieldValue(path)||{};
   const preset=scope.access==='read'&&!scope.allow_create?'read':scope.access==='write'&&scope.allow_create?'upload':null;
   const purpose=preset==='read'?(scope.execute?'run':'read'):preset==='upload'&&scope.execute?'upload-run':'custom';
   const hasRunnable=(scope.resources||[]).some((r:Json)=>['agent','workflow'].includes(r?.kind)&&r?.resource_id&&r?.execute&&['read','write'].includes(r?.access));
   return <>
     <Form.Item label="这把密钥要用来做什么？">
       <Select value={purpose} style={{maxWidth:360,width:'100%'}} aria-label="密钥用途"
         options={[{value:'read',label:'只读取资料'},{value:'run',label:'运行工作流或智能体'},{value:'upload-run',label:'上传材料并运行工作流或智能体'},{value:'custom',label:'手动设置（见下方）',disabled:true}]}
         onChange={v=>{
           form.setFieldValue([...path,'access'],v==='upload-run'?'write':'read');
           form.setFieldValue([...path,'execute'],v!=='read');
           form.setFieldValue([...path,'allow_create'],v==='upload-run');
         }}/>
     </Form.Item>
     <Form.Item name={[field.name,'all_resources']} label="可使用哪些资源">
       <Radio.Group options={[{value:false,label:'指定资源'},{value:true,label:'所属账号在该空间可访问的全部资源'}]}/>
     </Form.Item>
     {!scope.all_resources&&<ResourceRules name={[field.name,'resources']} absoluteName={[...path,'resources']} workspaceId={scope.workspace_id}/>}
     {scope.execute&&!scope.all_resources&&!hasRunnable&&<p role="status">要运行工作流或智能体，请添加对应资源，选择「可读取」或「可编辑」，并勾选该行的「可执行」。</p>}
     <p className="hint" aria-live="polite">当前设置 · {scope.all_resources?'账号可访问的全部资源':'指定资源'} · {accessOptions.find(option=>option.value===scope.access)?.label||'未设置内容权限'} · {scope.execute?'允许执行':'关闭执行'} · {scope.allow_create?'允许上传和创建':'关闭上传和创建'}</p>
     <details><summary>分别调整权限（可选）</summary>
       <Form.Item name={[field.name,'access']} label="内容权限"><Select options={accessOptions} onChange={v=>{if(v!=='write')form.setFieldValue([...path,'allow_create'],false);}}/></Form.Item>
       <Form.Item name={[field.name,'execute']} valuePropName="checked"><Checkbox>允许在此空间执行已授权的工作流和智能体</Checkbox></Form.Item>
       <Form.Item name={[field.name,'allow_create']} valuePropName="checked"><Checkbox disabled={scope.access!=='write'}>允许上传与导入新资源（需要可编辑权限）</Checkbox></Form.Item>
     </details>
   </>;
 }}</Form.Item>
 <Button danger onClick={()=>remove(field.name)}>移除空间</Button></section>)}<Form.ErrorList errors={errors}/><Button onClick={()=>add({access:'view',all_resources:false,execute:false,allow_create:false,resources:[]})}>添加授权空间</Button></>}</Form.List></Form></Modal>
 <Modal title="保存此密钥" keyboard={false} closable={false} open={!!secret} maskClosable={false} onCancel={()=>setSecret('')} footer={<Space><Button onClick={()=>void Promise.resolve().then(()=>navigator.clipboard.writeText(secret)).then(()=>message.success('已复制')).catch(()=>message.warning('无法自动复制，请手动选中密钥复制。'))}>复制密钥</Button><Button type="primary" onClick={()=>setSecret('')}>已保存，关闭</Button></Space>}><p>密钥只显示一次。请保存到接入系统的安全配置中，避免贴到聊天或演示资料里。</p><Input.Password readOnly autoComplete="off" value={secret} aria-label="一次性平台密钥"/></Modal>
 <Modal title="创建空间" maskClosable={false} okText="创建空间" open={spaceOpen} confirmLoading={busy} onCancel={spaceDraft.close} onOk={()=>void act(async()=>{await send('/platform/spaces',await checkedFields(spaceForm));setSpaceOpen(false);await load();})}><ErrorBanner error={error}/><Form onValuesChange={spaceDraft.mark} form={spaceForm} layout="vertical"><Form.Item name="name" label="空间名称" rules={[{required:true,whitespace:true,message:'请输入名称'}]}><Input maxLength={100}/></Form.Item></Form></Modal>
 <Modal title={`${memberSpace?.name||''} · 空间成员`} open={!!memberSpace} width={780} footer={null} onCancel={memberDraft.close}><ErrorBanner error={error}/><Table<Json> rowKey="user_id" dataSource={members} columns={[{title:'账号',render:(_,m)=>m.display_name||m.username},{title:'角色',dataIndex:'role_name'},{title:'状态',render:(_,m)=>m.active?'有效':'已撤销'},{title:'操作',render:(_,m)=><Popconfirm title="撤销该成员对此空间的访问？" onConfirm={()=>act(async()=>{await send(`/platform/spaces/${memberSpace!.id}/members`,{user_id:m.user_id,role_id:m.role_id,active:false},'PUT');await loadMembers(memberSpace!);})}><Button disabled={!m.active} danger>撤销</Button></Popconfirm>}]} pagination={false}/>{memberSpace&&<SpaceRoleEditor workspaceId={memberSpace.id} roles={roles} onSaved={()=>loadMembers(memberSpace)}/>}<Form onValuesChange={memberDraft.mark} form={memberForm} layout="vertical" style={{marginTop:20}}><Form.Item name="user_id" label="账号" rules={[{required:true,message:'请选择账号'}]}>{users.length?<Select options={users.filter(u=>u.active).map(u=>({value:u.id,label:u.display_name||u.username}))}/>:<Input placeholder="账号ID"/>}</Form.Item><Form.Item name="role_id" label="空间角色" rules={[{required:true,message:'请选择角色'}]}><Select options={roles.map(r=>({value:r.id,label:r.name}))}/></Form.Item><Button type="primary" loading={busy} onClick={()=>void act(async()=>{await send(`/platform/spaces/${memberSpace!.id}/members`,{...await checkedFields(memberForm),active:true},'PUT');await loadMembers(memberSpace!);})}>保存授权</Button></Form></Modal>
 </>;
}
