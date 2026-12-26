'use client';
import {checkedFields,useDraftDialog} from './form-guide';
import { menuLabels } from '@/lib/ui-labels';
import { formatError, errorMessage, type FormattedError } from '@/lib/errors';
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Collapse, Drawer, Empty, Form, Input, Modal, Popconfirm, Select, Skeleton, Space, Table, Tabs, Tag } from 'antd';
import { ApiOutlined, ArrowLeftOutlined, EditOutlined, LinkOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Json, list, request, send, time } from '@/lib/api';
import { PluginDraft, pluginPayload, removeEndpoint, upsertEndpoint } from '@/lib/plugin-draft';
import { successfulDraftTest } from '@/lib/plugin-test';
import { compileFields, extractResponseFields, FieldDefinition, schemaFields, validateFields } from '@/lib/field-schema';
import { ArgumentsForm, FieldEditor } from './field-editor';
import { ErrorBanner, JsonView, PageTitle } from './shared';
import PluginCurlImport,{type CurlImportTarget} from './plugin-curl-import';
import type {CurlCreated} from '@/lib/plugin-curl-client';
import DocumentGeneratorPanel from './document-generator-panel';
import ToolCatalog from './tool-catalog';
import ToolOriginPolicy from './tool-origin-policy';
import { useSession } from './auth-gate';
import { hasPermission } from '@/lib/permissions';
export { BindingFields } from './tool-binding';
const blank=():PluginDraft=>({name:'',description:'',endpoints:[],tools:[]});
export default function PluginCenter({onNavigate}:{onNavigate:(url:string)=>void}){
  const { session } = useSession();
  const mayManageOrigins = session.user.role === 'super_admin' && hasPermission(session.user, 'roles.manage');
  const {message,modal}=App.useApp();const [connections,setConnections]=useState<Json[]>([]);const [plugins,setPlugins]=useState<Json[]>([]);const [service,setService]=useState<Json>();const [query,setQuery]=useState('');const [loading,setLoading]=useState(true);const [busy,setBusy]=useState('');const [error,setError]=useState<string|FormattedError>('');
  const [connectionOpen,setConnectionOpen]=useState(false);const [connectionId,setConnectionId]=useState<string>();const [connectionForm]=Form.useForm();
  const [detailOpen,setDetailOpen]=useState(false);const [selected,setSelected]=useState<string>();const [draft,setDraft]=useState<PluginDraft>(blank());const [dirty,setDirty]=useState(false);const [versions,setVersions]=useState<Json[]>([]);const [refs,setRefs]=useState<Json[]>([]);
  const [endpointOpen,setEndpointOpen]=useState(false);const [editing,setEditing]=useState<string>();const [endpointForm]=Form.useForm();const [inputFields,setInputFields]=useState<FieldDefinition[]>([]);const [outputFields,setOutputFields]=useState<FieldDefinition[]>([]);const [advanced,setAdvanced]=useState(false);const [rawInput,setRawInput]=useState('{}');const [rawOutput,setRawOutput]=useState('{}');
  const [testEndpoint,setTestEndpoint]=useState<string>();const [args,setArgs]=useState<Json>({});const [result,setResult]=useState<Json>();
  const [curlOpen,setCurlOpen]=useState(false),[curlTarget,setCurlTarget]=useState<CurlImportTarget>();const [importedEndpoint,setImportedEndpoint]=useState<string>();
  const [documentsOpen,setDocumentsOpen]=useState(false);
  const [resourceLibraryOpen,setResourceLibraryOpen]=useState(false);
  const [serviceId,setServiceId]=useState(()=>new URLSearchParams(typeof window==='undefined'?'':location.search).get('service')||'');
  const [showRaw,setShowRaw]=useState(false);
  const [fieldsEdited,setFieldsEdited]=useState(false);
  const [jsonEdited,setJsonEdited]=useState(false);
  const operationLock=useRef(false);
  const testGeneration=useRef(0);
  const testPanel=useRef<HTMLElement>(null);
  const servicePath=(id?:string)=>'?page=plugins'+(id?'&service='+encodeURIComponent(id):'');
  function rememberService(id:string){
    if(!id||id===serviceId)return;
    window.history.pushState({},'',servicePath(id));
    window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:false}}));
    setServiceId(id);setQuery('');
  }
  function parseSchema(value:string,name:string){
    try{
      const doc=JSON.parse(value);
      if(doc&&typeof doc==='object'&&!Array.isArray(doc))return doc;
    }catch{}
    throw new Error(name+'有误。请检查大括号、双引号和逗号，或切回表单填写。');
  }
  function switchMode(){
    if(!advanced&&fieldsEdited&&!jsonEdited){
      setRawInput(JSON.stringify(compileFields(inputFields),null,2));
      setRawOutput(JSON.stringify(compileFields(outputFields),null,2));
    }
    endpointDraft.mark();
    setAdvanced(value=>!value);
  }

  function invalidateTest(){testGeneration.current++;setResult(undefined);}
  const connectionDraft=useDraftDialog(connectionOpen,!!busy,'服务设置',()=>{setConnectionOpen(false);connectionForm.resetFields();setError('');});
  const endpointDraft=useDraftDialog(endpointOpen,!!busy,'接口设置',()=>{setEndpointOpen(false);setError('');});
  const pluginDraft=useDraftDialog(detailOpen&&!endpointOpen&&!curlOpen,!!busy,'插件',()=>{invalidateTest();setDetailOpen(false);},()=>dirty);
  async function act(key:string,fn:()=>Promise<void>){if(operationLock.current)return;
    operationLock.current=true;setBusy(key);setError('');
    try{await fn();}catch(e){setError(formatError(e));}finally{operationLock.current=false;setBusy('');}}
  const directoryAbort=useRef<AbortController | undefined>(undefined);
  const [directoryLoaded,setDirectoryLoaded]=useState(false);
  async function load(){directoryAbort.current?.abort();const controller=new AbortController();directoryAbort.current=controller;const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);setLoading(true);try{const[c,p]=await Promise.all([list('/connections',{signal}),list('/plugins?page_size=100&include_references=false',{signal})]);if(controller.signal.aborted)return;setDirectoryLoaded(true);setConnections(c);setPlugins(p);}finally{setLoading(false);}}
  useEffect(()=>{void act('load',load);return()=>directoryAbort.current?.abort();},[]);
  useEffect(()=>{
    if(!directoryLoaded)return;
    if(serviceId==='unassigned'){setService({id:serviceId,name:'待归属的历史插件'});return;}
    const found=connections.find(c=>c.id===serviceId);
    setService(found);
    if(serviceId&&!found&&!loading)setError('没有找到这个服务，可能已经停用或移除。请从列表重新选择。');
  },[directoryLoaded,serviceId,connections,loading]);
  useEffect(()=>{
    const restore=()=>{
      const params=new URLSearchParams(location.search);
      if(params.get('page')!=='plugins')return;
      setServiceId(params.get('service')||'');setQuery('');setError('');
      setDetailOpen(false);setEndpointOpen(false);setCurlOpen(false);setConnectionOpen(false);
      connectionForm.resetFields();invalidateTest();
    };
    window.addEventListener('zhangpu:route-accepted',restore);
    return ()=>window.removeEventListener('zhangpu:route-accepted',restore);
  },[connectionForm]);
  function connect(c?:Json){setError('');setConnectionId(c?.id);connectionForm.resetFields();connectionForm.setFieldsValue(c?{name:c.name,base_url:c.base_url,auth_type:c.auth_type,api_key_header:c.api_key_header,enabled:c.enabled}:{auth_type:'none',api_key_header:'X-API-Key',enabled:true});setConnectionOpen(true);}
  async function open(id?:string){await act('detail',async()=>{const p=id?await request(`/plugins/${id}`):{...blank(),default_connection_id:service?.id};setDraft(p as PluginDraft);setSelected(id);setDirty(false);invalidateTest();setTestEndpoint(p.endpoints[0]?.id);setArgs({});setVersions(id?await list(`/plugins/${id}/versions`):[]);setRefs(id?await list(`/plugins/${id}/references`):[]);setDetailOpen(true);});}
  function change(next:PluginDraft){setDraft(next);setDirty(true);invalidateTest();}
  async function save(){await act('save',async()=>{if(!draft.name.trim())throw Error('请填写插件名称');if(!draft.default_connection_id)throw Error('请先选择服务地址');const saved=await send(selected?`/plugins/${selected}`:'/plugins',pluginPayload(draft),selected?'PUT':'POST');setDraft(saved as PluginDraft);setSelected(saved.id);setDirty(false);invalidateTest();message.success('插件草稿已保存。请确认服务地址和测试内容，再发送测试请求。');
      try{await load();}catch{setError('草稿已保存，列表暂时未更新。关闭后请点「刷新」。');}});}
  function editEndpoint(id?:string){setError('');const e=draft.endpoints.find(v=>v.id===id);setEditing(id);endpointForm.resetFields();endpointForm.setFieldsValue(e?{...e,tools:draft.tools.filter(t=>t.endpoint_id===id)}:{id:`endpoint_${crypto.randomUUID().slice(0,8)}`,name:'',method:'GET',path:'',tools:[{id:`tool_${crypto.randomUUID().slice(0,8)}`,name:'',description:''}]});setInputFields(e?.input_fields||schemaFields(e?.input_schema,e?.method==='POST'?'body':'query'));setOutputFields(e?.output_fields||schemaFields(e?.output_schema));setRawInput(JSON.stringify(e?.input_schema||compileFields(e?.input_fields||[]),null,2));setRawOutput(JSON.stringify(e?.output_schema||compileFields(e?.output_fields||[]),null,2));setAdvanced(!!e&&!(e.input_fields||e.output_fields)&&!!(e.input_schema||e.output_schema));
    setShowRaw(!!e&&!(e.input_fields||e.output_fields)&&!!(e.input_schema||e.output_schema));setJsonEdited(false);setFieldsEdited(false);
    setEndpointOpen(true);}
  async function apply(){await act('endpoint',async()=>{const v=await checkedFields(endpointForm);if(!v.path.startsWith('/')||v.path.startsWith('//')){
        endpointForm.setFields([{name:'path',errors:['只填写服务地址后的部分，例如 /items/{id}。']}]);endpointForm.scrollToField('path',{block:'center',focus:true});return;
      }if(!advanced){validateFields(inputFields);validateFields(outputFields);await send('/plugins/fields/compile',{method:v.method,path:v.path,input_fields:inputFields,output_fields:outputFields});}const previous=draft.endpoints.find(e=>e.id===editing)||{};const e:Json={...previous,id:v.id,name:v.name,method:v.method,path:v.path,read_only:true};delete e.input_fields;delete e.output_fields;delete e.input_schema;delete e.output_schema;Object.assign(e,advanced?{input_schema:parseSchema(rawInput,'输入格式'),output_schema:parseSchema(rawOutput,'输出格式')}:{input_fields:inputFields,output_fields:outputFields});change(upsertEndpoint(draft,editing,e,v.tools||[]));setTestEndpoint(e.id);setEndpointOpen(false);void message.success('接口已加入草稿。请再点「保存草稿」保存整个插件。');});}
  function openCurl(append=false){
    const revision=(draft as Json).revision;if(append&&(!selected||dirty||!Number.isInteger(revision)||revision<1))return;
    setCurlTarget(append?{id:selected!,revision,name:draft.name,connection_id:draft.default_connection_id}:undefined);setCurlOpen(true);
  }
  function curlCreated(value:CurlCreated){
    setConnections(items=>[value.connection,...items.filter(item=>item.id!==value.connection.id)]);setPlugins(items=>[value.plugin,...items.filter(item=>item.id!==value.plugin.id)]);setService(value.connection);rememberService(value.connection.id);setDraft(value.plugin as PluginDraft);setSelected(value.plugin.id);setDirty(false);invalidateTest();setTestEndpoint(value.endpoint_id);setArgs({});if(selected!==value.plugin.id){setVersions([]);setRefs([]);}setDetailOpen(true);setImportedEndpoint(value.endpoint_id);message.success('已创建接口草稿，请核对输入输出字段；尚未测试或发布。');
  }
  useEffect(()=>{if(importedEndpoint&&draft.endpoints.some(item=>item.id===importedEndpoint)){editEndpoint(importedEndpoint);setImportedEndpoint(undefined);}},[draft,importedEndpoint]);
  const visible=plugins.filter(p=>`${p.name} ${p.description}`.toLowerCase().includes(query.toLowerCase())&&(service?.id==='unassigned'?!p.default_connection_id:p.default_connection_id===service?.id));
  const endpoint=draft.endpoints.find(e=>e.id===testEndpoint);const fields=endpoint?.input_fields||schemaFields(endpoint?.input_schema,endpoint?.method==='POST'?'body':'query');
  return <><PageTitle eyebrow="SERVICES & TOOLS" title={menuLabels.plugins} description={service?'先新建插件、添加接口，再保存草稿。测试成功后可以发布。':'先添加服务地址，选择服务后再管理它的插件。已有 cURL 命令时也可以直接导入。'} action={<Space>{mayManageOrigins&&<ToolOriginPolicy/>}<Button disabled={!!busy} onClick={()=>setResourceLibraryOpen(true)}>工具目录</Button><Button disabled={!!busy} onClick={()=>setDocumentsOpen(true)}>Word / Excel / PPT</Button><Button disabled={!!busy} onClick={()=>openCurl()}>从 cURL 导入</Button><Button icon={<ReloadOutlined/>} onClick={()=>void act('load',load)}>刷新</Button><Button type="primary" icon={<PlusOutlined/>} onClick={()=>service&&service.id!=='unassigned'?void open():connect()}>{service&&service.id!=='unassigned'?'新建插件':'添加服务地址'}</Button></Space>}/><ErrorBanner error={error}/>
  {!service?<>{loading?<Skeleton active/>:<div className="service-grid">{connections.map(c=><div className="service-card" key={c.id}><button className="service-open" onClick={()=>onNavigate(servicePath(c.id))}><span className="resource-icon blue"><LinkOutlined/></span><h3>{c.name}</h3><p>{c.base_url}</p><Space><Tag>{c.auth_type==='none'?'无需鉴权':c.credential_configured?'鉴权已配置':'待配置凭据'}</Tag><span className="subtle">{plugins.filter(p=>p.default_connection_id===c.id).length}个插件</span></Space></button><Button size="small" type="text" icon={<EditOutlined/>} onClick={()=>connect(c)}>编辑服务</Button></div>)}{plugins.some(p=>!p.default_connection_id)&&<button className="service-card" onClick={()=>onNavigate(servicePath('unassigned'))}><h3>待归属的历史插件</h3><p>选择服务地址后保存，既有版本与数据保留。</p></button>}{directoryLoaded&&!connections.length&&<Empty description="先添加第一个服务地址"/>}</div>}</>:<><div className="library-breadcrumb"><Button icon={<ArrowLeftOutlined/>} onClick={()=>onNavigate(servicePath())}>全部服务</Button><strong>{service.name}</strong><span className="subtle">{service.base_url}</span>{service.id!=='unassigned'&&<Button type="text" onClick={()=>connect(service)}>编辑地址与鉴权</Button>}</div><section className="panel"><div className="catalog-toolbar"><Input allowClear aria-label="搜索插件" placeholder="搜索这个服务的插件" value={query} onChange={e=>setQuery(e.target.value)}/></div><Table<Json> rowKey="id" loading={loading} dataSource={visible} locale={{emptyText:query.trim()?'没有匹配的插件，请换个名称或清除搜索。':'这个服务还没有插件。点「新建插件」开始。'}} scroll={{x:650}} pagination={{pageSize:10}} columns={[{title:'插件',render:(_,p)=><Button type="link" onClick={()=>void open(p.id)}>{p.name}</Button>},{title:'业务说明',dataIndex:'description'},{title:'接口 / 工具',render:(_,p)=>`${p.endpoints.length} / ${p.tools.length}`},{title:'状态',dataIndex:'status',render:v=><Tag>{v==='published'?'已发布':v==='archived'?'已归档':v==='disabled'?'已停用':!v||v==='draft'?'草稿':'待核对'}</Tag>},{title:'操作',render:(_,p)=><Button size="small" onClick={()=>void open(p.id)}>管理</Button>}]} /></section></>}
  <DocumentGeneratorPanel open={documentsOpen} onClose={()=>setDocumentsOpen(false)}/>
  <ToolCatalog open={resourceLibraryOpen} onClose={()=>setResourceLibraryOpen(false)}/>
  <PluginCurlImport open={curlOpen} connections={connections} target={curlTarget} preferredConnectionId={service?.id!=='unassigned'?service?.id:undefined} onClose={refresh=>{setCurlOpen(false);setCurlTarget(undefined);if(refresh)void act('load',load);}} onCreated={curlCreated}/>
  <Modal maskClosable={false} okText="保存服务" title={connectionId?'编辑服务地址':'添加服务地址'} open={connectionOpen} confirmLoading={busy==='connection'} onCancel={connectionDraft.close} onOk={()=>void act('connection',async()=>{const v=await checkedFields(connectionForm);const saved=await send(connectionId?`/connections/${connectionId}`:'/connections',v,connectionId?'PUT':'POST');connectionDraft.saved();connectionForm.resetFields();setConnectionOpen(false);
       setConnections(items=>[saved,...items.filter(item=>item.id!==saved.id)]);setService(saved);rememberService(saved.id);
       void message.success('服务地址已保存。现在可以新建插件。');
       try{await load();}catch{setError('服务已保存，列表没有刷新。请手动刷新，无需重复添加。');}})}><ErrorBanner error={error}/><Form name="service" disabled={!!busy} onValuesChange={connectionDraft.mark} form={connectionForm} layout="vertical"><Form.Item name="name" label="服务名称" rules={[{required:true,whitespace:true,message:"请给服务起一个容易识别的名称。"}]}><Input placeholder="例如：客户服务系统"/></Form.Item><Form.Item name="base_url" label="服务地址 URL" rules={[{required:true},{type:'url',message:'请输入完整服务地址'}]}><Input placeholder="https://example.com/api/v1"/></Form.Item><Form.Item name="auth_type" label="验证方式" extra="按服务提供方的说明选择。有密钥时请填在下方，避免写入网址。"><Select options={[{value:'none',label:'无需鉴权'},{value:'bearer',label:'Bearer Token'},{value:'api_key',label:'API Key'}]}/></Form.Item><Form.Item noStyle shouldUpdate>{()=>connectionForm.getFieldValue('auth_type')!=='none'&&<><Form.Item name="secret" preserve={false} rules={[{required:!connectionId,whitespace:true,message:"请输入服务提供方给你的凭据。"}]} label={connectionId?'更新凭据（留空保留原值）':'凭据'}><Input.Password autoComplete="new-password"/></Form.Item>{connectionForm.getFieldValue('auth_type')==='api_key'&&<Form.Item name="api_key_header" label="密钥字段名（请求头）" rules={[{required:true,whitespace:true,message:"按服务提供方的说明填写字段名。"}]}><Input/></Form.Item>}</>}</Form.Item><Form.Item name="enabled" label="服务状态"><Select options={[{value:true,label:'启用'},{value:false,label:'停用'}]}/></Form.Item></Form><p className="hint">保存或关闭后会清空本次填写的凭据。</p></Modal>
  <Drawer width="min(1180px,calc(100vw - 20px))" open={detailOpen} onClose={pluginDraft.close} title={<div className="drawer-title"><span className="resource-icon blue"><ApiOutlined/></span><div>{draft.name||'新建插件'}<small>{dirty?'有未保存修改':!selected?'尚未保存':'草稿已保存'}</small></div></div>} extra={<Space wrap><Button onClick={()=>void save()} loading={busy==='save'}>保存草稿</Button><Popconfirm title="发布这个插件版本？" description="新版本可供选择。已经选定旧版本的智能体不受影响。" okText="确认发布" cancelText="取消" disabled={!selected||dirty||!!busy||!successfulDraftTest(result)} onConfirm={async()=>{
        if(!selected||dirty||busy||!successfulDraftTest(result))return;
        await act('publish',async()=>{
          await send(`/plugins/${selected}/publish`);invalidateTest();message.success('插件新版本已发布。');
          try{setVersions(await list(`/plugins/${selected}/versions`));await load();}catch{setError('版本已发布，请刷新列表查询，无需重复发布。');}
        });}}>
        <Button type="primary" disabled={!selected||dirty||!!busy||!successfulDraftTest(result)} loading={busy==='publish'}>发布新版本</Button></Popconfirm></Space>}>
  <ErrorBanner error={error}/>
      <p role="status" className="hint">{!draft.endpoints.length?'先填写插件名称，再点「添加接口」。':dirty||!selected?'点「保存草稿」后就能测试接口。':!successfulDraftTest(result)?'选择一个接口，核对后点「发送测试请求」。系统会实际访问所选服务。':'测试通过。确认接口和使用范围后，可发布新版本。'}</p>
      <div className="field-grid"><div><label className="argument-label">插件名称 *</label><Input aria-label="插件名称" value={draft.name} onChange={e=>change({...draft,name:e.target.value})}/></div><div><label className="argument-label">所属服务地址 *</label><Select aria-label="插件所属服务" style={{width:'100%'}} value={draft.default_connection_id} options={connections.map(c=>({value:c.id,label:c.name}))} onChange={default_connection_id=>change({...draft,default_connection_id})}/></div></div><label className="argument-label">业务说明</label><Input.TextArea aria-label="插件描述" value={draft.description} onChange={e=>change({...draft,description:e.target.value})} style={{marginBottom:20}}/>
  <Tabs items={[{key:'interfaces',label:`接口与工具 (${draft.endpoints.length})`,children:<><section className="panel"><div className="panel-heading"><h2>接口列表</h2><Space><Button disabled={!!busy||dirty||!!selected&&(!Number.isInteger((draft as Json).revision)||(draft as Json).revision<1)} onClick={()=>openCurl(!!selected)}>从 cURL 导入接口</Button><Button icon={<PlusOutlined/>} onClick={()=>editEndpoint()}>添加接口</Button></Space></div><Table<Json> rowKey="id" pagination={false} scroll={{x:700}} dataSource={draft.endpoints} columns={[{title:'接口',dataIndex:'name'},{title:'方法 / 相对路径',render:(_,e)=><><Tag>{e.method}</Tag><code>{e.path}</code></>},{title:'工具',render:(_,e)=>draft.tools.filter(t=>t.endpoint_id===e.id).map(t=>t.name).join('、')},{title:'操作',render:(_,e)=><Space><Button size="small" onClick={()=>editEndpoint(e.id)}>编辑字段</Button><Button size="small" onClick={()=>{setTestEndpoint(e.id);setArgs({});invalidateTest();testPanel.current?.scrollIntoView({block:"center"});}}>测试</Button><Popconfirm title="从当前草稿移除这个接口和关联工具？" onConfirm={()=>change(removeEndpoint(draft,e.id))}><Button size="small" danger>移除</Button></Popconfirm></Space>}]} /></section><section className="panel" ref={testPanel}><div className="panel-heading"><h2>测试这个接口</h2><Tag>{dirty?'请先保存草稿':'真实请求'}</Tag></div><Select aria-label="测试接口" style={{width:'100%',marginBottom:20}} value={testEndpoint} options={draft.endpoints.map(e=>({value:e.id,label:`${e.method} ${e.name} ${e.path}`}))} onChange={id=>{setTestEndpoint(id);setArgs({});invalidateTest();}}/><ArgumentsForm fields={fields} value={args} onChange={value=>{setArgs(value);invalidateTest();}}/><Button type="primary" disabled={!selected||dirty||!testEndpoint||!draft.default_connection_id} loading={busy==='test'} onClick={()=>void act('test',async()=>{invalidateTest();const generation=testGeneration.current;const response=await send(`/plugins/${selected}/test`,{endpoint_id:testEndpoint,connection_id:draft.default_connection_id,arguments:args});if(generation===testGeneration.current)setResult(response);})}>发送测试请求</Button>{result&&<><h3>响应预览</h3><JsonView value={result.output_values||result.data||result}/><Button disabled={!endpoint} onClick={()=>{editEndpoint(testEndpoint);setOutputFields(extractResponseFields(result.output_values||result.data));message.info('已提取响应字段，请检查类型和必填项后保存');}}>从响应提取输出字段</Button><Collapse items={[{key:'result',label:'完整脱敏响应与来源',children:<JsonView value={result}/>}]} /></>}</section></>},{key:'versions',label:`发布版本 (${versions.length})`,children:<Table<Json> rowKey="id" dataSource={versions.slice().reverse()} columns={[{title:'版本',render:(_,v)=><Tag>v{v.version}</Tag>},{title:'发布时间',dataIndex:'created_at',render:time},{title:'冻结配置',render:(_,v)=><Collapse ghost items={[{key:v.id,label:'查看快照',children:<JsonView value={v}/>}]} />}]} />},{key:'refs',label:`引用 (${refs.length})`,children:<JsonView value={refs}/>}]} />
  </Drawer>
  <Modal maskClosable={false} title="配置接口与字段" width="min(1240px,calc(100vw - 20px))" open={endpointOpen} confirmLoading={busy==='endpoint'} onOk={()=>void apply()} onCancel={endpointDraft.close} okText="应用到草稿"><ErrorBanner error={error}/><Form name="endpoint" disabled={busy==="endpoint"} onValuesChange={endpointDraft.mark} form={endpointForm} layout="vertical"><div className="field-grid"><Form.Item name="name" label="接口名称" rules={[{required:true}]}><Input placeholder="例如：查询订单详情"/></Form.Item><Form.Item name="id" label="接口标识" extra="已自动生成，通常不用改。" rules={[{required:true}]}><Input disabled={!!editing}/></Form.Item><Form.Item name="method" label="请求方法"><Select options={[{value:'GET',label:'GET · 查询'},{value:'POST',label:'POST · 提交查询参数'}]}/></Form.Item><Form.Item name="path" label="相对路径" extra="只填服务地址后面的部分。" rules={[{required:true}]}><Input placeholder="/orders/{order_id}"/></Form.Item></div><div hidden={advanced}><fieldset style={{padding:0,border:0,minWidth:0}} disabled={advanced}><h3>输入字段</h3><FieldEditor value={inputFields} onChange={value=>{endpointDraft.mark();setFieldsEdited(true);setInputFields(value);}}/><h3>输出字段</h3><FieldEditor output value={outputFields} onChange={value=>{endpointDraft.mark();setFieldsEdited(true);setOutputFields(value);}}/></fieldset></div><p className="hint">路径中每个 {'{参数}'} 都需添加同名、必填的路径参数。登录凭据请填在所属服务的设置里。</p><p className="hint">{advanced?'当前按高级设置保存，表单字段仅供参考。':'当前按上面的表单保存。'}</p>
          <Collapse activeKey={showRaw?['json']:[]} onChange={keys=>setShowRaw(keys.includes('json'))} items={[{key:'json',label:'高级设置（JSON Schema）',children:<><p>只有当前方式的设置会保存。切换不会同步两份内容，保存前请核对。</p>
           <Button disabled={!!busy} onClick={switchMode}>{advanced?'改用表单保存':'改用高级设置保存'}</Button>
           <div className="field-grid"><div><label>输入格式</label><Input.TextArea aria-label="高级输入格式" readOnly={!advanced} rows={8} value={rawInput} onChange={e=>{endpointDraft.mark();setJsonEdited(true);setRawInput(e.target.value);}}/></div><div><label>输出格式</label><Input.TextArea aria-label="高级输出格式" readOnly={!advanced} rows={8} value={rawOutput} onChange={e=>{endpointDraft.mark();setJsonEdited(true);setRawOutput(e.target.value);}}/></div></div></>}]} /><h3>供智能体使用的工具</h3><Form.List name="tools">{(items,{add,remove})=><>{items.map(f=><div className="tool-binding-card" key={f.key}><div className="field-grid"><Form.Item name={[f.name,'name']} label="工具名称" rules={[{required:true}]}><Input placeholder="例如：查询订单"/></Form.Item><Form.Item name={[f.name,'id']} label="工具标识" extra="已自动生成，通常不用改。" rules={[{required:true}]}><Input/></Form.Item></div><Form.Item name={[f.name,'description']} label="工具说明" extra="告诉智能体何时调用这个工具，例如，用户询问订单状态时按订单号查询。" rules={[{required:true,whitespace:true,message:`第${(editing?draft.endpoints.findIndex(e=>e.id===editing):draft.endpoints.length)+1}个接口的工具说明不能为空`}]}><Input/></Form.Item><Button danger size="small" onClick={()=>{endpointDraft.mark();remove(f.name);}}>移除这个工具</Button></div>)}<Button onClick={()=>{endpointDraft.mark();add({id:`tool_${crypto.randomUUID().slice(0,8)}`,name:''});}}>添加工具</Button></>}</Form.List></Form></Modal></>;
}
