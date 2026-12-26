'use client';
import {useEffect,useState} from 'react';
import {Button,Collapse,Descriptions,InputNumber,Select,Space,Switch,Tag,App} from 'antd';
import {Json,list,request,send} from '@/lib/api';
import {hasPermission,canOpenPage} from '@/lib/permissions';
import {formatError,type FormattedError} from '@/lib/errors';
import {useSession} from './auth-gate';
import {ErrorBanner,JsonView,PageTitle} from './shared';

function example(schema:Json):unknown{
 if(schema.default!==undefined)return schema.default;
 if(schema.enum?.length)return schema.enum[0];
 if(schema.type==='object')return Object.fromEntries(Object.entries(schema.properties||{}).map(([key,value])=>[key,example(value as Json)]));
 if(schema.type==='array')return [];
 return schema.type==='boolean'?false:schema.type==='number'||schema.type==='integer'?0:'';
}
export default function AssetApiAccess({onNavigate}:{onNavigate:(page:string)=>void}){
 const {session}=useSession();const {modal,message}=App.useApp();
 const [title,setTitle]=useState('');
 const [loaded,setLoaded]=useState(false);
 const [published,setPublished]=useState<string>();
 const [reloadNeeded,setReloadNeeded]=useState(false);
 const mayEdit=canOpenPage(session.user,'agents');
 const listTarget=mayEdit?'agents':'workbench';
 const [asset,setAsset]=useState({kind:'agent',id:''});const {kind,id}=asset;
 useEffect(()=>{const query=new URLSearchParams(window.location.search);const type=query.get('kind');
   if(type==='agent'||type==='workflow')setAsset({kind:type,id:query.get('id')||''});
   setLoaded(true);},[]);
 const [resourceAccess,setResourceAccess]=useState<Json>(),[config,setConfig]=useState<Json>(),[versions,setVersions]=useState<Json[]>([]),[sourceVersion,setSourceVersion]=useState<string>(),[selected,setSelected]=useState<string>(),[budget,setBudget]=useState(8192),[timeout,setTimeoutSeconds]=useState(120),[fileTypes,setFileTypes]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState<string|FormattedError>('');
 const canPublish=hasPermission(session.user,'platform.api.publish')&&resourceAccess?.edit===true;const canManageKeys=['platform.keys.manage','platform.keys.admin','spaces.manage'].some(key=>hasPermission(session.user,key));
 const path=`/platform/assets/${kind}/${encodeURIComponent(id)}/api`;
 async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError(formatError(e));}finally{setBusy(false);}}
 async function load(){const [result,source]=await Promise.all([request(path),request(`/${kind==='agent'?'agents':'workflows'}/${encodeURIComponent(id)}`)]);setTitle(source.name||source.title||"");setResourceAccess(source.access);setConfig(result);setSelected(current=>{
      const preferred=current||new URLSearchParams(window.location.search).get('version');
      return result.versions.some((v:Json)=>v.id===preferred)?preferred:result.versions.at(-1)?.id;
    });if(kind==='agent'){const values=await list(`/agents/${encodeURIComponent(id)}/versions`);setVersions(values);setSourceVersion(current=>current||values.at(-1)?.id);}}
 async function readPublished(){
   try{await load();setReloadNeeded(false);}
   catch(e){setReloadNeeded(true);throw e;}
 }
 async function publishedNow(id:string){
   setPublished(id);
   setSelected(id);
   await readPublished();
   void message.success('已发布一个固定版本，下方可以查看调用地址。');
 }
 useEffect(()=>{if(id)void act(load);},[kind,id]);
 const version=config?.versions.find((value:Json)=>value.id===selected);const absolute=(url:string)=>new URL(url,location.origin).href;
 const parameters=version?example(version.input_schema):{};
 const tokenSample=config?`curl -X POST '${absolute(config.token_url)}' \\\n  -H 'Content-Type: application/json' \\\n  --data '{"api_key":"<平台密钥>"}'`:'';
 const invokeSample=version?`curl -X POST '${absolute(version.invoke_url)}' \\\n  -H 'Authorization: Bearer <短令牌>' \\\n  -H 'Idempotency-Key: <每次新任务的唯一标识>' \\\n  -H 'Content-Type: application/json' \\\n  --data '${JSON.stringify({parameters,...(kind==='agent'?{prompt:'本次任务描述'}:{})}).replace(/'/g,"'\\''")}'`:'';
 return <><PageTitle eyebrow="API ACCESS" title="API 接入配置" description="需要从其他系统调用时，先发布固定版本，再给接入系统的密钥授权。之后修改草稿，不会改变已发布的内容。" action={<Button onClick={()=>onNavigate(!mayEdit||!id?listTarget:kind==='workflow'?`?page=agents&workflow=${encodeURIComponent(id)}&view=canvas`:`?page=agents&agent=${encodeURIComponent(id)}`) }>{mayEdit&&id?'返回详情':mayEdit?'回到 AI工作室':'返回工作台'}</Button>}/>
    <ErrorBanner error={error}/>
    {loaded&&!id&&<section className="panel"><p>这个链接缺少项目。请从项目详情打开“API 调用”。</p></section>}
    {id&&!config&&<section className="panel">{busy?<p role="status">正在读取项目…</p>:<Button onClick={()=>void act(load)}>重新读取项目</Button>}</section>}
    {config&&<><section className="panel">
    <div className="panel-heading"><h2>{title||'当前项目'}</h2><Tag>{kind==='workflow'?'工作流':'智能体'}</Tag></div>
    <details className="hint"><summary>查看项目和空间编号</summary><p>项目编号 {id}</p><p>空间编号 {config.workspace_id}</p></details>
    {reloadNeeded&&<div role="status"><p>操作已提交，最新设置还没读到。请重新读取后确认，避免重复操作。</p><Button loading={busy} onClick={()=>void act(readPublished)}>重新读取设置</Button></div>}
    <Descriptions column={1} items={[{key:'state',label:'状态',children:<Space><Tag>{config?.enabled?'已开放调用':'未开放调用'}</Tag>{config&&config.versions.length>0&&canPublish&&<Switch checked={config.enabled} checkedChildren="启用" unCheckedChildren="停用" disabled={busy||reloadNeeded} onChange={enabled=>modal.confirm({title:enabled?'启用此资源API？':'停用后将拒绝新调用和结果读取。',onOk:()=>act(async()=>{await send(path,{expected_revision:config.revision,enabled},'PUT');await readPublished();})})}/>}</Space>}]} /><Space wrap style={{marginTop:16}}>{kind==='agent'&&<Select aria-label="固定智能体发布版本" style={{minWidth:230}} value={sourceVersion} placeholder="选择已发布智能体版本" options={versions.map(v=>({value:v.id,label:`第 ${v.version} 版`}))} onChange={setSourceVersion}/>}<details><summary>调整用量、等待时间和输出文件（可选）</summary><Space wrap><label>每次调用令牌预留 <InputNumber aria-label="调用令牌预留" min={1} max={1000000} value={budget} onChange={value=>setBudget(value||8192)}/></label><label>调用超时（秒） <InputNumber aria-label="调用超时秒数" min={1} max={600} value={timeout} onChange={value=>setTimeoutSeconds(value||120)}/></label><Select mode="multiple" aria-label="允许的输出文件类型" style={{minWidth:220}} placeholder="允许的输出文件类型" value={fileTypes} onChange={setFileTypes} options={['text','image','audio','pdf','docx','xlsx','pptx','csv'].map(value=>({value,label:value.toUpperCase()}))}/></Space></details><Button type="primary" disabled={reloadNeeded||!config||!canPublish||(kind==='agent'&&!sourceVersion)} loading={busy} onClick={()=>modal.confirm({title:'发布当前配置为一个固定 API 版本？',onOk:()=>act(async()=>{const result=await send(path+'/publish',{expected_revision:config!.revision,...(kind==='agent'?{agent_version_id:sourceVersion}:{}),runtime_policy:{token_reservation:budget,timeout_seconds:timeout,allowed_file_types:fileTypes}});await publishedNow(result.id);})})}>发布 API 版本</Button>{canManageKeys&&<Button onClick={()=>onNavigate('?'+new URLSearchParams({page:'platform-access',kind,id,...(version?{version:version.id}:{})}).toString())}>管理平台密钥与空间授权</Button>}</Space>
      {kind==='agent'&&canPublish&&!versions.length&&!busy&&<p role="status">请先返回智能体详情发布一个可用版本，再回来配置接口。</p>}
      {!canPublish&&<p role="status">如需发布，请联系负责人开通项目编辑和 API 发布权限。</p>}</section>
 {version?<section className="panel"><div className="panel-heading"><h2>调用已发布版本</h2><Select aria-label="API发布版本" style={{minWidth:200}} value={selected} onChange={value=>{
        setSelected(value);
        const query=new URLSearchParams(window.location.search);
        query.set('version',value);
        window.history.replaceState(window.history.state,'','?'+query);
        window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:true,filters:true}}));
      }} options={config!.versions.map((v:Json)=>({value:v.id,label:`第 ${v.version} 版`}))}/></div><Descriptions column={1} items={[{key:'id',label:'发布版本编号',children:version.id},{key:'invoke',label:'调用地址 · POST',children:absolute(version.invoke_url)},{key:'result',label:'结果地址 · GET',children:absolute(version.result_url).replace(/%7Brun_id%7D/i,'{run_id}')}]}/><p className="hint">把结果地址中的 {'{run_id}'} 换成实际运行编号。任务还在处理时，用同一个编号查询，避免重复提交。</p>
    <Collapse style={{marginTop:20}} items={[{key:'input',label:'输入参数与示例',children:<><JsonView value={version.input_schema}/><JsonView value={{parameters,...(kind==='agent'?{prompt:'本次任务描述'}:{})}}/></>},{key:'output',label:'返回结果字段',children:<JsonView value={version.output_schema}/>},{key:'token',label:'交换短令牌 · curl (Bash)',children:<pre style={{whiteSpace:'pre-wrap'}}>{tokenSample}</pre>},{key:'invoke',label:'调用示例 · curl (Bash)',children:<pre style={{whiteSpace:'pre-wrap'}}>{invokeSample}</pre>}]} /><p>调用需单独获得执行授权。保存草稿不会改变这个已发布版本。</p></section>:<section className="panel"><p>{published?"正在确认新版本，请先重新读取设置。":"尚未发布 API 版本。只在工作台使用时可以跳过这一步。"}</p></section>}</>}</>;
}
