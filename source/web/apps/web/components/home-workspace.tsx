'use client';
import {useEffect,useRef,useState} from 'react';
import {Alert,Button,Select,Skeleton,Tag} from 'antd';
import {DatabaseOutlined,HistoryOutlined,ReloadOutlined,RobotOutlined} from '@ant-design/icons';
import {currentIdentityEpoch,Json,list,reportClientError,send} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {canOpenPage} from '@/lib/permissions';
import {toMessageEnvelope} from '@/lib/workflow/messages';
import {conversationChoices,chooseConversation,rememberedConversation,rememberConversation} from '@/lib/conversation-home';
import type {MessageDraft} from '@/lib/workflow/types';
import {useSession} from './auth-gate';
import ConversationComposer from './conversation-composer';
import {runHref} from '@/lib/run-links';
import {ErrorBanner} from './shared';
import RunAnswer from './run-answer';
export default function HomeWorkspace({onNavigate}:{onNavigate:(page:string)=>void}){
 const {session,permissionsChecking}=useSession();
 const scope=`${currentIdentityEpoch()}:${session.user.tenant_id}:${session.user.workspace_id}:${session.user.id}:${[...(session.user.permissions||[])].sort().join(',')}`;
 return <Conversation key={scope} user={session.user} permissionsChecking={permissionsChecking} onNavigate={onNavigate}/>;
}
function Conversation({user,permissionsChecking,onNavigate}:{user:Json;permissionsChecking:boolean;onNavigate:(page:string)=>void}){
 const can=(page:string)=>!permissionsChecking&&canOpenPage(user,page),identityKey=String(currentIdentityEpoch()),active=useRef(true);
 const [agents,setAgents]=useState<Json[]>([]),[loading,setLoading]=useState(true),[loadFailed,setLoadFailed]=useState(false),[attempt,setAttempt]=useState(0),[agentId,setAgentId]=useState<string>();
 const [error,setError]=useState<string|FormattedError>(''),[busy,setBusy]=useState(false),[lastAttempt,setLastAttempt]=useState<{message:MessageDraft;agentId:string;kind:'agent'|'workflow'}>(),[run,setRun]=useState<Json>();
 const [missingReceipt, setMissingReceipt] = useState(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  if(permissionsChecking)return;
  const epoch=currentIdentityEpoch(),controller=new AbortController();
  const current=()=>!controller.signal.aborted&&epoch===currentIdentityEpoch();
  setLoading(true);setLoadFailed(false);setError('');setAgents([]);
  void list('/agents/conversations',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])}).then(values=>{
    if(!current())return;
    const choices=conversationChoices(values);setAgents(choices);
    setAgentId(previous=>{const chosen=chooseConversation(choices,previous||rememberedConversation(user));rememberConversation(user,chosen);return chosen;});
  },e=>{
    if(!current())return;
    const value=formatError(e);
    setLoadFailed(true);setError(value);
    const code=e?.name==='TimeoutError'?'CONVERSATION_LIST_TIMEOUT':e instanceof TypeError?'CONVERSATION_LIST_NETWORK':undefined;
    if(code)void reportClientError(code).then(reference=>{if(current()&&reference)setError({...value,request_id:reference});});
  }).finally(()=>{if(current())setLoading(false);});
  return()=>controller.abort();
 },[permissionsChecking,attempt]);
 const selected=agents.find(value=>value.id===agentId);
 const inputSchema=selected?.input_schema;
 useEffect(()=>{
   setRun(undefined);setMissingReceipt(false);setLastAttempt(undefined);
 },[agentId]);
 const project = selected ? {id:selected.id, kind:selected.kind==='workflow'?'workflow' as const:'agent' as const} : undefined;
 async function execute(draft:MessageDraft,inputs:Json):Promise<boolean>{
  const chosen=selected;
  if(!active.current||identityKey!==String(currentIdentityEpoch())||!chosen||permissionsChecking||busy||run&&['queued','running','pending','resuming','outcome_unknown'].includes(run.status))return false;
  if(chosen.access?.execute!==true){setError('当前账号还不能使用这个项目，请联系项目负责人开通权限。');return false;}
  const epoch=currentIdentityEpoch(),current=()=>active.current&&epoch===currentIdentityEpoch();
  const target=chosen.kind==='workflow'?{workflow_id:chosen.id}:{agent_id:chosen.id,agent_version_id:chosen.conversation_version_id};
  setLastAttempt({message:draft,agentId:chosen.id,kind:chosen.kind==='workflow'?'workflow':'agent'});setBusy(true);setError('');setRun(undefined);setMissingReceipt(false);
  try{const value=await send('/runs',{...target,inputs,message:toMessageEnvelope(draft)});if(current())setRun(value);return true;}
  catch(e){
    if(current()){
      const reason=formatError(e);
      const lost=e instanceof TypeError || (e as Json)?.name==='TimeoutError' || (e as Json)?.status>=500
        || ['OUTCOME_UNKNOWN','LEASE_LOST','REQUEST_OUTCOME_UNCONFIRMED'].includes(reason.code || '');
      setMissingReceipt(lost);
      setError(lost ? {...reason,message:'消息可能已经送达，请先核对运行记录，避免重复发送。'} : reason);
    }
    return false;
  }
  finally{if(current())setBusy(false);}
 }
 const choices=agents.length>0&&<div className="chat-composer-options">
   <Select aria-label="选择智能体或工作流" placeholder="选择已发布的智能体或工作流" value={agentId} disabled={busy||!!run&&['queued','running','pending','resuming','outcome_unknown'].includes(run.status)} onChange={id=>{setError('');setAgentId(id);rememberConversation(user,id);}} options={agents.map(a=>({value:a.id,label:`${a.name} · ${a.kind==='workflow'?'工作流':a.workflow_agent?'带工作流的智能体':'智能体'}`}))}/>
   <Button type="text" icon={<ReloadOutlined/>} aria-label="刷新对话助手" disabled={busy||!!run&&['queued','running','pending','resuming'].includes(run.status)} onClick={()=>setAttempt(value=>value+1)}/>
 </div>;
 const shortcuts=[
   {page:'data',label:'数据中心',icon:<DatabaseOutlined/>},
   {page:'agents',label:'AI 工作室',icon:<RobotOutlined/>},
 ].filter(({page})=>can(page));
 return <div className="home-stack">
  <section className="home-hero conversation-hero">
    <span className="conversation-orbit" aria-hidden="true"><span/></span>
    <div className="conversation-heading">
      <div><h1>有什么可以帮你？</h1><p>选择智能体或已发布工作流，开始处理你的任务。</p></div>
      {can('runs')&&<Button icon={<HistoryOutlined/>} href={runHref(project)} target="_blank" rel="noopener noreferrer">{project?'项目运行记录':'运行记录'}</Button>}
    </div>
    <ErrorBanner error={error}/>
    {missingReceipt && error && can('runs') && <Button href={runHref(project)} target="_blank" rel="noopener noreferrer">核对运行记录</Button>}
    {loading?<Skeleton active paragraph={{rows:2}}/>:loadFailed?<Button onClick={()=>setAttempt(value=>value+1)}>重新加载对话助手</Button>:<>
      {!agents.length&&<Alert type="info" message="尚无可用的智能体或工作流" description={can('agents')?'创建并发布一个智能体或工作流，或请资源所有者共享已发布的应用。':'请联系工作空间管理员或资源所有者，将你加入某个已发布应用的使用范围。授权后点击下方按钮刷新。'} action={can('agents')?<Button type="primary" onClick={()=>onNavigate('?page=agents&create=1')}>新建智能体或工作流</Button>:undefined}/>}
      {choices}
      {selected&&<ConversationComposer key={JSON.stringify([identityKey,agentId,selected?.conversation_version_id])} identityKey={identityKey} schema={inputSchema} disabled={selected?.access?.execute!==true||permissionsChecking||!!run&&run.status==='outcome_unknown'} busy={busy||!!run&&['queued','running','pending','resuming'].includes(run.status)} execute={execute}/>}

      {!agents.length&&<Button type="text" onClick={()=>setAttempt(value=>value+1)}>刷新可用助手</Button>}
    </>}
  </section>
  {!run&&shortcuts.length>0&&<section className="panel conversation-shortcuts">
    <h2>常用入口</h2>{shortcuts.map(({page,label,icon})=><Button key={page} icon={icon} onClick={()=>onNavigate(page)}>{label}</Button>)}
  </section>}
  {run&&<section className="panel">{lastAttempt&&<div className="chat-sent-message"><p>{lastAttempt.message.text||({image:'图片消息',audio:'语音消息',file:'文件消息',mixed:'附件消息'} as Json)[lastAttempt.message.type]}</p>{lastAttempt.message.attachments.map(a=><Tag key={a.id}>{a.filename}</Tag>)}</div>}
    <RunAnswer key={run.id} run={run} update={setRun} canRead={can('runs')}
      scope={lastAttempt ? {kind:lastAttempt.kind,id:lastAttempt.agentId} : undefined}/>
  </section>}
 </div>;
}
