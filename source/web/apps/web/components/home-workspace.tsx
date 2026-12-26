'use client';
import {TaskChoice, TaskHeading, TaskShelf, AnswerJump} from './task-choice';
import {useDraftDialog,useProtectChanges} from './form-guide';
import {App as HomeApp,Popconfirm} from 'antd';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Alert,Button,Select,Skeleton,Tag} from 'antd';
import {EditOutlined,PlusOutlined,DatabaseOutlined,HistoryOutlined,ReloadOutlined,RobotOutlined} from '@ant-design/icons';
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
 const [error,setError]=useState<string|FormattedError>(''),[busy,setBusy]=useState(false),[lastAttempt,setLastAttempt]=useState<{message:MessageDraft;manual:Json;agentId:string;kind:'agent'|'workflow'}>(),[run,setRun]=useState<Json>();
 const [missingReceipt, setMissingReceipt] = useState(false);
 const [projectDraft,setProjectDraft]=useState(false);
 const [mainDraft,setMainDraft]=useState(false);
 const answer=useRef<HTMLElement>(null);
 const [editQuestion,edit]=useState<MessageDraft&{manual:Json;agentId:string}>();
 useEffect(()=>{if(run?.id)answer.current?.scrollIntoView({block:'start'});},[run?.id]);
 useEffect(()=>{edit(undefined);},[agentId]);
 const pendingProjects=useRef(new Set<string>());
 // A received task continues on the server. Across project switches remember
 // its handle only, never the question, input files or a cached answer.
 const activeRuns=useRef(new Map<string,{id:string;status:string}>());
 const track=useCallback((next:Json)=>{
   if(!agentId)return;
   const {id,status}=next;
   if(id && ['queued','pending','running','resuming','waiting_approval','paused','outcome_unknown'].includes(status))
     activeRuns.current.set(agentId,{id,status});
   else activeRuns.current.delete(agentId);
   setRun(next);
 },[agentId]);
 const {message:notice}=HomeApp.useApp();
 const isSending=busy;
 useProtectChanges(isSending,()=>true,()=>{
   void notice.info('正在发送，请等收到结果再离开。');return false;
 });
 const draft=useDraftDialog(!isSending,isSending,'未发送的消息',()=>{},()=>projectDraft||mainDraft);
 async function switchProject(id:string){
   if(id===agentId||isSending||loading)return;
   if((projectDraft||mainDraft)&&!(await draft.guard()))return;
   if(!active.current)return;
   edit(undefined);setProjectDraft(false);setError('');setAgentId(id);
   const params=new URLSearchParams({page:'workbench',project:id});
   window.history.replaceState(window.history.state,'','?'+params);
   window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:true,filters:true}}));
   rememberConversation(user,id);
 }
 async function refreshChoices(){
   if(isSending||loading||(projectDraft&&!(await draft.guard()))||!active.current)return;
   setProjectDraft(false);setAttempt(value=>value+1);

 }

 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  if(permissionsChecking)return;
  const epoch=currentIdentityEpoch(),controller=new AbortController();
  const current=()=>!controller.signal.aborted&&epoch===currentIdentityEpoch();
  setLoading(true);setLoadFailed(false);setError('');setAgents([]);
  void list('/agents/conversations',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])}).then(values=>{
    if(!current())return;
    const choices=conversationChoices(values);setAgents(choices);
    const target=new URLSearchParams(location.search).get('project');
    if(target){
      if(!choices.some(choice=>choice.id===target)){
        setError('这个项目未发布、已移除或不在你的使用范围内。请在下方重新选择。');
        setAgentId('');return;
      }
      setAgentId(target);return;
    }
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
   const previous=agentId?activeRuns.current.get(agentId):undefined;
   setRun(previous);setMissingReceipt(!!agentId&&pendingProjects.current.has(agentId));setLastAttempt(undefined);
 },[agentId]);
 const project = selected ? {id:selected.id, kind:selected.kind==='workflow'?'workflow' as const:'agent' as const} : undefined;
 async function execute(draft:MessageDraft,inputs:Json,manual:Json):Promise<boolean>{
  const chosen=selected;
  if(missingReceipt||!active.current||identityKey!==String(currentIdentityEpoch())||!chosen||permissionsChecking||busy||run&&['queued','running','pending','resuming','outcome_unknown'].includes(run.status))return false;
  if(chosen.access?.execute!==true){setError('当前账号还不能使用这个项目，请联系项目负责人开通权限。');return false;}
  const epoch=currentIdentityEpoch(),current=()=>active.current&&epoch===currentIdentityEpoch();
  const target=chosen.kind==='workflow'?{workflow_id:chosen.id}:{agent_id:chosen.id,agent_version_id:chosen.conversation_version_id};
  setLastAttempt({message:draft,manual,agentId:chosen.id,kind:chosen.kind==='workflow'?'workflow':'agent'});setBusy(true);setError('');setRun(undefined);setMissingReceipt(false);
  try{const value=await send('/runs',{...target,inputs,message:toMessageEnvelope(draft)});if(current())track(value);return true;}
  catch(e){
    if(current()){
      const reason=formatError(e);
      const lost=e instanceof TypeError || (e as Json)?.name==='TimeoutError' || (e as Json)?.status>=500
        || ['OUTCOME_UNKNOWN','LEASE_LOST','REQUEST_OUTCOME_UNCONFIRMED'].includes(reason.code || '');
      if(lost)pendingProjects.current.add(chosen.id);setMissingReceipt(lost);
      setError(lost ? {...reason,message:'消息可能已经送达，请先核对运行记录，避免重复发送。'} : reason);
    }
    return false;
  }
  finally{if(current())setBusy(false);}
 }

 const locked=busy||!!run&&['queued','running','pending','resuming','outcome_unknown'].includes(run.status);
 const reading=!!run;
 const items:Json[]=[...agents];
 const choices=items.length>0&&<TaskChoice items={items} selected={agentId} busy={isSending} loading={loading||permissionsChecking}
   change={id=>void switchProject(id)} refresh={()=>void refreshChoices()} history={can('runs')?runHref(project):undefined} project={!!project}/>;
 const others=<TaskShelf items={items.filter(item=>item.id!==agentId)} disabled={locked||loading} onChoose={id=>void switchProject(id)}/>;
 const answerActions=run&&['succeeded','cancelled','failed','interrupted'].includes(run.status)&&!run.metadata_only&&
   <>
        {lastAttempt&&(lastAttempt.message.text||lastAttempt.message.attachments.length>0)&&<Button type="text" aria-label="修改原问题" icon={<EditOutlined aria-hidden="true"/>} disabled={projectDraft||locked}
          onClick={()=>edit({...lastAttempt.message,manual:lastAttempt.manual,agentId:lastAttempt.agentId})}>修改原问题</Button>}
        <Button type="text" aria-label="开始新任务" icon={<PlusOutlined aria-hidden="true"/>} disabled={locked||projectDraft} onClick={()=>{setRun(undefined);setLastAttempt(undefined);edit(undefined);
          requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.home-stack .chat-composer textarea')?.focus());}}>开始新任务</Button>
   </>;
 return <div className="home-stack" data-reading={reading}>
  <section className="home-hero conversation-hero" aria-label="工作台">
    {!reading?<TaskHeading/>:<AnswerJump key={agentId} primary={false}/>}
  {run&&<section ref={answer} className="task-result" aria-label="任务结果">{lastAttempt&&<div className="chat-sent-message"><p>{lastAttempt.message.text||({image:'图片消息',audio:'语音消息',file:'文件消息',mixed:'附件消息'} as Json)[lastAttempt.message.type]}</p>{lastAttempt.message.attachments.map(a=><Tag key={a.id}>{a.filename}</Tag>)}</div>}
    <RunAnswer actions={answerActions} key={run.id} run={run} update={track} canRead={can('runs')}
      scope={lastAttempt ? {kind:lastAttempt.kind,id:lastAttempt.agentId} : project}/>
    {run.status==='outcome_unknown'&&<Popconfirm title="已经核对这次运行了吗？"
      description="这里只会清空工作台，不会取消或重做之前的任务。未确认结果前，请不要再次提交相同内容。"
      okText="已核对，开始新任务" cancelText="返回核对"
      onConfirm={()=>{if(agentId)activeRuns.current.delete(agentId);setLastAttempt(undefined);setRun(undefined);edit(undefined);}}>
      <Button type="text">核对后开始新任务</Button></Popconfirm>}

  </section>}

    <ErrorBanner error={error}/>
    {missingReceipt && can('runs') && <Button href={runHref(project)} target="_blank" rel="noopener noreferrer">核对运行记录</Button>}
    {missingReceipt&&!error&&<p className="hint" role="alert">上一次发送的结果还没确认。请先查看运行记录或联系项目负责人，以免重复发送。</p>}
    {missingReceipt&&<Popconfirm title="已经核对上一次的发送结果了吗？"
        description="继续编辑不会重新发送。若任务已经开始，请在运行记录里查看进度。"
        okText="已核对，继续编辑" cancelText="暂不处理" onConfirm={()=>{if(agentId)pendingProjects.current.delete(agentId);setMissingReceipt(false);setError('');}}>
      <Button type="link">我已核对，继续编辑</Button></Popconfirm>}
    {selected&&selected.access?.execute!==true&&<p className="hint" role="status">你能查看这个项目。要发送任务，请联系负责人开通运行权限。</p>}
    {loading?<Skeleton active paragraph={{rows:2}}/>:loadFailed?<Button onClick={()=>setAttempt(value=>value+1)}>重新加载对话助手</Button>:<>
      {!agents.length&&<Alert type="info" message="尚无可用的智能体或工作流" description={can('agents')?'可以到 AI 工作室发布项目，也可以请同事分享已发布的项目。':'请同事分享一个已发布的项目。收到后，刷新这里即可开始。'} action={can('agents')?<Button type="primary" onClick={()=>onNavigate('?page=agents&create=1')}>新建智能体或工作流</Button>:undefined}/>}
      {!selected&&choices}
      {selected&&<ConversationComposer options={choices} editQuestion={editQuestion?.agentId===agentId?editQuestion:undefined} followUp={!!run} onDraft={setProjectDraft} key={JSON.stringify([identityKey,agentId,selected?.conversation_version_id])} identityKey={identityKey} schema={inputSchema} disabled={missingReceipt||selected?.access?.execute!==true||permissionsChecking||!!run&&run.status==='outcome_unknown'} busy={busy||!!run&&['queued','running','pending','resuming'].includes(run.status)} execute={execute}/>}

      {!agents.length&&<Button type="text" onClick={()=>setAttempt(value=>value+1)}>刷新可用助手</Button>}
    </>}
    {!reading&&!loading&&items.length>1&&others}
  </section>
 </div>;
}
