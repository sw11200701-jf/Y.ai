'use client';
import { HistoryOutlined, NodeIndexOutlined } from '@ant-design/icons';
import {timedLoad} from '@/lib/load-timing';
import {runHref} from '@/lib/run-links';
import { menuLabels } from '@/lib/ui-labels';
import { formatError, errorMessage, type FormattedError } from '@/lib/errors';
import { useCallback,useEffect,useRef,useState } from 'react';
import { ArchiveAssetButton, AssetRecycleBin } from './asset-recycle-bin';
import {PublicationBadges, PublicationDialog, type Audience} from './asset-publication';
import WorkflowStudio, {loadWorkflowStudio} from './workflow-code-loader';
import { Alert, App, Button, Collapse, Drawer, Empty, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Timeline, Tabs, Skeleton } from 'antd';
import { ArrowLeftOutlined, BookOutlined, DeleteOutlined, ExperimentOutlined, MessageOutlined, PlusOutlined, RobotOutlined, SaveOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons';
import { Binding, currentIdentityEpoch, defaultQuery, Json, list, request, send, time } from '@/lib/api';
import { agentContract, baseAgentFields, bindingId, supportedAgentPayload, isWorkflowAsset, requireAgentModelContract } from '@/lib/agent-studio';
import { useSession } from './auth-gate';
import {agentDraftFingerprint} from '@/lib/agent-draft';
import { hasPermission } from '@/lib/permissions';
import { applicationApiLocation } from '@/lib/application-api-navigation';
import type { ApplicationAssetSelection } from '@/lib/application-api-presentation';
import ModelPicker from './model-picker';
import AgentDocumentTools from './agent-document-tools';
import {assertAgentDocumentTools} from '@/lib/agent-document-tools';
import {modelIssues,modelParameterAllowed,type ModelChoice} from '@/lib/model-catalog';
import AgentDataResources from './agent-data-resources';
import AgentParameterEditor,{ParameterValue} from './agent-parameter-editor';
import {parameterInitialValue,parameterReferences} from '@/lib/agent-parameter-schema';
import { BindingFields } from './tool-binding';
import RunReport from './run-report';
import { cleanValue } from '@/lib/workflow/history-values';
import { ErrorBanner, JsonView, PageTitle, Status } from './shared';
import {MessageWorkflowCreate} from './workflow-studio/message-workflow-create';
import {messageKinds} from '@/lib/workflow/messages';
import {workflowApi} from '@/lib/workflow/api';
import type {MessageKind,NodeRegistry} from '@/lib/workflow/types';
const emptyInput = { type: 'object', properties: {}, additionalProperties: false };
const initialValues = { name: '', description: '', planner_mode: 'model', system_prompt: '你是企业工作助手。使用已授权的知识与工具完成任务，保留来源，说明不确定信息。', model_parameters: { max_tokens: 2048 }, input_schema: emptyInput, output_schema: {type:'object'}, opening_message: '你好，把需要整理的资料或要完成的任务交给我。', suggested_questions_text: '整理这项任务需要的信息并给出下一步建议', max_rounds: 4, context_budget: 8192 };
export default function Agents({ onNavigate }: { onNavigate: (p: string) => void; modelConfigured: boolean }) {
  const {session,permissionsChecking}=useSession();const [dataResources,setDataResources]=useState<Json[]>([]);
  // Console onNavigate runs the registered page/canvas guard once and fences identity changes.
  const openApplicationApi=!permissionsChecking?(source:ApplicationAssetSelection)=>onNavigate(`?page=asset-api&kind=${source.kind}&id=${encodeURIComponent(source.id)}`):undefined;
  const { message, modal } = App.useApp(); const [form] = Form.useForm();const [selectedModel,setSelectedModel]=useState<ModelChoice>();const configuredModelId=Form.useWatch('model_config_id',form),documentTools=Form.useWatch('document_tools',form);const modelVersion=Form.useWatch('model_config_version',form);const modelParameters=Form.useWatch('model_parameters',form);const contextBudget=Form.useWatch('context_budget',form);
  const [agents, setAgents] = useState<Json[]>([]);const [workflows,setWorkflows]=useState<Json[]>([]);const [standalone,setStandalone]=useState<string|null>();const [configLoading,setConfigLoading]=useState(true); const [connections, setConnections] = useState<Json[]>([]); const [versions, setVersions] = useState<Json[]>([]); const [documents, setDocuments] = useState<Json[]>([]);
  const [fields, setFields] = useState<string[]>(baseAgentFields); const [paths, setPaths] = useState<string[]>([]); const [contractError, setContractError] = useState(''); const [debugFailure, setDebugFailure] = useState<Json>();
  const [kindFilter,setKindFilter]=useState<'all'|'agent'|'workflow'>('all');
  const [search, setSearch] = useState(''); const [editor, setEditor] = useState(false); const [agent, setAgent] = useState<Json>(); const [draftTouched, setDirty] = useState(false);
  const [bindings, setBindings] = useState<Partial<Binding>[]>([]); const [toolSettings, setToolSettings] = useState<Json[]>([]); const [knowledge, setKnowledge] = useState<string[]>([]);
  const [debugPrompt, setDebugPrompt] = useState('整理这项任务需要的信息并给出下一步建议'); const [debugInputs, setDebugInputs] = useState<Json>({}); const [debugResult, setDebugResult] = useState<Json>(); const [debugSent, setDebugSent] = useState(''); const [run, setRun] = useState<Json>();
  const inputSchema=Form.useWatch('input_schema',form)||emptyInput;
  const canEdit=agent?.access?.edit!==false;const canExecute=hasPermission(session.user,'resources.execute')&&agent?.access?.execute!==false;
  const plannerMode=Form.useWatch('planner_mode',form)||'model';
  const [versionOpen, setVersionOpen] = useState(false); const [agentVersions, setAgentVersions] = useState<Json[]>([]); const [references, setReferences] = useState<Json[]>([]);
  const [publicationOpen, setPublicationOpen] = useState(false);
  const [catalogLoaded,setCatalogLoaded]=useState(false);
  const catalogRequest=useRef<AbortController | undefined>(undefined);
  const [studioTab,setStudioTab]=useState('config'); const [workflowDirty,setWorkflowDirty]=useState(false); const [initialLoading,setInitialLoading]=useState(true);
  const [error, setError] = useState<string|FormattedError>(''); const [busy, setBusy] = useState('');const busyRef=useRef('');busyRef.current=busy;
  const [agentType,setAgentType]=useState<'simple'|'advanced'>('simple');const [createOpen,setCreateOpen]=useState(false);const [fullPage,setFullPage]=useState(false);
  const [standaloneMessageKind,setStandaloneMessageKind]=useState<MessageKind>();const [standaloneCreationNonce,setStandaloneCreationNonce]=useState(0);const standaloneCreationRoute=useRef('');
  const [messageRegistry,setMessageRegistry]=useState<NodeRegistry|null>(null);const [messageRegistryError,setMessageRegistryError]=useState('');const messageRegistryRequest=useRef(0);
  const loadMessageRegistry=useCallback(async()=>{const epoch=currentIdentityEpoch(),ticket=++messageRegistryRequest.current;setMessageRegistry(null);setMessageRegistryError('');try{const value=await workflowApi.registry();if(epoch===currentIdentityEpoch()&&ticket===messageRegistryRequest.current)setMessageRegistry(value);}catch(error){if(epoch===currentIdentityEpoch()&&ticket===messageRegistryRequest.current)setMessageRegistryError(errorMessage(error));}},[]);
  useEffect(()=>{
    if(!createOpen)return;
    const epoch=currentIdentityEpoch();
    let active=true;
    setConfigLoading(true);
    timedLoad('configuration',()=>agentContract()).then(contract=>{
      if(active&&epoch===currentIdentityEpoch())setFields(contract.fields.length?contract.fields:baseAgentFields);
    }).catch(e=>{if(active&&epoch===currentIdentityEpoch())setContractError(errorMessage(e));})
      .finally(()=>{if(active&&epoch===currentIdentityEpoch())setConfigLoading(false);});
    return ()=>{active=false;setConfigLoading(false);};
  },[createOpen]);
  useEffect(()=>{if(!createOpen)return;void loadMessageRegistry();return()=>{messageRegistryRequest.current++;};},[createOpen,loadMessageRegistry]);
  const draftBaseline=useRef<string|undefined>(undefined),draftState=useRef({agentType,bindings,toolSettings,knowledge,dataResources});draftState.current={agentType,bindings,toolSettings,knowledge,dataResources};
  Form.useWatch([],form);
  const currentDraft=()=>agentDraftFingerprint({values:form.getFieldsValue(true),...draftState.current});
  const dirty=editor&&(draftBaseline.current===undefined?draftTouched:currentDraft()!==draftBaseline.current);
  const leaveGuard=useRef<(()=>boolean|Promise<boolean>)|null>(null);const acceptedUrl=useRef('');const configDialog=useRef<{finish:(allowed:boolean)=>void;destroy:()=>void}|null>(null);const selection=useRef(0),assetLoad=useRef(0);const dirtyRef=useRef(false);dirtyRef.current=dirty;
  const editorVisible=useRef(editor),canvasVisible=useRef(false);editorVisible.current=editor&&!fullPage;canvasVisible.current=standalone!==undefined||(editor&&fullPage&&agentType==='advanced');
  const registerLeaveGuard=useCallback((guard:(()=>boolean|Promise<boolean>)|null)=>{leaveGuard.current=guard;},[]);
  function discardConfig(){return new Promise<boolean>(resolve=>{let instance:{destroy:()=>void}|undefined;const ticket={finish(allowed:boolean){if(configDialog.current!==ticket)return;configDialog.current=null;resolve(allowed);},destroy(){instance?.destroy();ticket.finish(false);}};configDialog.current=ticket;instance=modal.confirm({title:'配置尚未保存',content:'离开将放弃本次修改。你可以继续编辑后保存。',centered:true,okText:'放弃修改并离开',cancelText:'继续编辑',onOk:()=>ticket.finish(true),onCancel:()=>ticket.finish(false)});});}
  async function canLeave(){if(editorVisible.current&&draftBaseline.current!==undefined)dirtyRef.current=currentDraft()!==draftBaseline.current;if(configDialog.current)return false;
    if(['save','publish','debug','run'].includes(busyRef.current)){
      void message.info(['debug','run'].includes(busyRef.current)?'正在提交，请等系统返回结果再离开。':'正在保存，请稍后再离开。');return false;
    }const identity=currentIdentityEpoch();const selected=selection.current;if(editorVisible.current&&dirtyRef.current&&await discardConfig()!==true)return false;if(identity!==currentIdentityEpoch()||selected!==selection.current)return false;const allowed=canvasVisible.current&&leaveGuard.current?await leaveGuard.current():true;return allowed===true&&identity===currentIdentityEpoch()&&selected===selection.current;}
  function updateUrl(url:string,replace=false){acceptedUrl.current=url;window.history[replace?'replaceState':'pushState']({},'',url);window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace}}));}
  function agentUrl(id:string,canvas=false){return `?page=agents&agent=${encodeURIComponent(id)}${canvas?'&view=canvas':''}`;}
  async function showCanvas(){if(await canLeave()!==true)return;setFullPage(true);setStudioTab('workflow');updateUrl(agentUrl(agent!.id,true));}
  function backFromCanvas(){editorVisible.current=false;canvasVisible.current=false;dirtyRef.current=false;setDirty(false);leaveGuard.current=null;setStandalone(undefined);setFullPage(false);setEditor(false);updateUrl('?page=agents');}
  function cancelOpening(){selection.current++;busyRef.current='';setBusy('');setInitialLoading(false);backFromCanvas();}
  const supports = (field: string) => fields.includes(field);
  const route = (suffix: string) => paths.includes(`/api/v1/agents/{agent_id}/${suffix}`) || paths.includes(`/api/v1/agents/{id}/${suffix}`);
  async function act(key: string, fn: () => Promise<void>) {
    if(['save','publish','debug','run'].includes(busyRef.current))return;
    busyRef.current=key;setBusy(key); setError(''); try { await fn(); } catch (e) {
      if((e as Json)?.writeUnconfirmed&&['debug','run','save'].includes(key))setSubmissionPending(true);
      setError(formatError(e)); } finally { if(busyRef.current===key){busyRef.current='';setBusy('');} } }
  async function load() {
    const epoch=currentIdentityEpoch(),ticket=++assetLoad.current;
    catalogRequest.current?.abort();
    const controller=new AbortController();
    catalogRequest.current=controller;
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
    let items:Json[],flows:Json[];
    try {
      [items,flows]=await timedLoad('assets',()=>Promise.all([list('/agents?page_size=100',{signal}),list('/workflows',{signal})]));
    } catch(e) {
      if (controller.signal.aborted) return;
      controller.abort();
      throw e;
    }
    if(epoch!==currentIdentityEpoch()||ticket!==assetLoad.current)return;setAgents(items);setWorkflows(flows);setCatalogLoaded(true);setInitialLoading(false);
  }
  async function loadConfig(){const epoch=currentIdentityEpoch();setConfigLoading(true);
    try{const contract=await timedLoad('configuration',()=>agentContract());if(epoch!==currentIdentityEpoch())return;setFields(contract.fields.length?contract.fields:baseAgentFields);setPaths(contract.paths);setContractError('');setConfigLoading(false);
      const reads=await Promise.allSettled([list('/plugins?page_size=100&include_references=false').then(async plugins=>{const versions=await Promise.all(plugins.map(plugin=>list(`/plugins/${plugin.id}/versions`)));if(epoch===currentIdentityEpoch())setVersions(versions.flat().filter(x=>x.status==='published'));}),list('/connections').then(value=>{if(epoch===currentIdentityEpoch())setConnections(value);}),hasPermission(session.user,'page.knowledge')?list(contract.paths.includes('/api/v1/knowledge-bases')?'/knowledge-bases':'/documents').then(value=>{if(epoch===currentIdentityEpoch())setDocuments(value);}):Promise.resolve()]);
      if(epoch===currentIdentityEpoch()){const failed=reads.find(r=>r.status==='rejected');if(failed?.status==='rejected')setError(formatError(failed.reason));}
    }catch(e){if(epoch===currentIdentityEpoch())setContractError(errorMessage(e));}finally{if(epoch===currentIdentityEpoch())setConfigLoading(false);}
  }
  function openStandalone(id:string|null,changeUrl=true,kind?:MessageKind){selection.current++;setDirty(false);setEditor(false);const chosen=id===null?kind:undefined;const routeKey=id||`new:${chosen||'business'}`;if(id===null&&(changeUrl||standaloneCreationRoute.current!==routeKey))setStandaloneCreationNonce(value=>value+1);standaloneCreationRoute.current=routeKey;setStandaloneMessageKind(chosen);setStandalone(id);setFullPage(true);if(changeUrl)updateUrl(`?page=agents&workflow=${encodeURIComponent(id||'new')}&view=canvas${chosen?`&message_type=${chosen}`:''}`);}

  useEffect(() => {
    const restore = (event?:Event) => { const target=(event as CustomEvent)?.detail?.url||(location.pathname||'')+location.search;const query=new URLSearchParams(target.split('?')[1]||'');acceptedUrl.current=target;if(query.get('page')!=='agents'&&query.get('page')!=='workflows'){setEditor(false);setFullPage(false);return;}setCreateOpen(query.get('create')==='1'&&!query.has('workflow')&&!query.has('agent'));const flow=query.get('workflow');if(flow){const requested=flow==='new'?query.get('message_type'):null;const kind=messageKinds.find(item=>item.type===requested)?.type;if(requested&&!kind){setError('未知消息入口类型，请重新选择');setStandalone(undefined);setEditor(false);setFullPage(false);return;}openStandalone(flow==='new'?null:flow,false,kind);return;}setStandalone(undefined);const id=query.get('agent');if(id)void open(id==='new'?undefined:id,false);else {setEditor(false);setFullPage(false);} };
    restore();void load().catch(e=>setError(formatError(e))).finally(()=>setInitialLoading(false));
    window.addEventListener('zhangpu:route-accepted',restore);return()=>window.removeEventListener('zhangpu:route-accepted',restore);
  }, []);
  useEffect(() => {
    if (!editor || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [editor, dirty]);
  useEffect(()=>{const guard=(event:Event)=>{const waitUntil=(event as CustomEvent).detail?.waitUntil;if(waitUntil)waitUntil(canLeave());else if(editorVisible.current&&dirtyRef.current||canvasVisible.current&&leaveGuard.current)event.preventDefault();};window.addEventListener('zhangpu:before-navigation',guard);return()=>{selection.current++;assetLoad.current++;catalogRequest.current?.abort();configDialog.current?.destroy();window.removeEventListener('zhangpu:before-navigation',guard);};},[]);
  async function open(id?: string, changeUrl = true, type:'simple'|'advanced'='simple',targetCanvas=false) {
    const selected=++selection.current;
    await act('open', async () => {
      setEditor(false);setAgent(undefined);setRun(undefined);setDebugResult(undefined);
      setDebugFailure(undefined);setDebugPrompt('整理这项任务需要的信息并给出下一步建议');
      setSelectedModel(undefined);setAgentVersions([]);setReferences([]);setVersionOpen(false);
      setSubmissionPending(false);
      const value=id?await timedLoad('owner',()=>request(`/agents/${id}`,{signal:AbortSignal.timeout(15000)})):undefined;
      if(selected!==selection.current)return;
      const inferred=value?.agent_type||(value?.main_workflow_id?'advanced':type);setAgentType(inferred);setDataResources(value?.data_resources||[]);const canvas=!!id&&inferred==='advanced'&&(targetCanvas||new URLSearchParams(location.search).get('view')==='canvas');setFullPage(canvas);
      setStudioTab('config');setWorkflowDirty(false);setAgent(value); setBindings(value?.bindings || []); setKnowledge((value?.knowledge_resources || []).filter((r: Json) => r.enabled !== false).map((r: Json) => r.resource_id));
      const settings = await Promise.all((value?.bindings || []).map(async (b: Binding) => { const key = await bindingId(b); const setting = value?.tool_settings?.find((s: Json) => s.binding_id === key); return { parameter_mode: setting?.parameter_mode || 'automatic', enabled: setting?.enabled !== false, fixed_arguments_text: JSON.stringify(setting?.fixed_arguments || {}, null, 2) }; }));
      if(selected!==selection.current)return;setToolSettings(settings); form.resetFields(); form.setFieldsValue({ ...initialValues, ...value, input_schema:value?.input_schema||emptyInput,output_schema:value?.output_schema||{type:'object'}, suggested_questions_text: (value?.suggested_questions || ['整理这项任务需要的信息并给出下一步建议']).join('\n') });
      setDebugInputs(parameterInitialValue(value?.input_schema||emptyInput) as Json);
      draftBaseline.current=agentDraftFingerprint({values:form.getFieldsValue(true),agentType:inferred,bindings:value?.bindings||[],toolSettings:settings,knowledge:(value?.knowledge_resources||[]).filter((r:Json)=>r.enabled!==false).map((r:Json)=>r.resource_id),dataResources:value?.data_resources||[]});
      setEditor(true);if(!canvas)void loadConfig();setInitialLoading(false); setDirty(false); setDebugResult(undefined); setDebugSent(''); setRun(undefined); setError('');
      if (changeUrl) updateUrl(agentUrl(id||'new',canvas));
    });
  }

  // Bring errors on hidden tabs back into view before users try to save again.
  const [submissionPending,setSubmissionPending]=useState(false);
  function showIssue(tab:string, selector:string,details=false) {
    setStudioTab(tab);
    requestAnimationFrame(()=>{
      const target=document.querySelector<HTMLElement>(selector);
      if(!target)return;
      if(details)for(const el of Array.from(target.querySelectorAll('details')))el.open=true;
      target.scrollIntoView({block:'center'});
      target.querySelector<HTMLElement>('input:not(:disabled):not([type=hidden]),textarea:not(:disabled),button:not(:disabled)')?.focus({preventScroll:true});
    });
  }
  function fixedArguments(index:number) {
    const setting=toolSettings[index];
    try{
      const result=JSON.parse(setting?.fixed_arguments_text||'{}');
      if(result && typeof result==='object' && !Array.isArray(result))return result;
    }catch{}
    showIssue('plugins','#agent-binding-'+index);
    throw Error('第 '+(index+1)+' 个工具的固定参数需要一组名称和值。例如 {"数量":3}。不确定时可选择自动填写。');
  }
  async function persistAgent() {
      if(agent?.skill_bindings?.length)throw Error('旧Skill绑定应用当前不受支持；原配置保留，不能保存后继续执行。');
      await form.validateFields().catch(error=>{
        if(error?.errorFields?.length){
          setStudioTab('config');
          const field=error.errorFields[0].name;
          requestAnimationFrame(()=>{
            const el=form.getFieldInstance(field)?.nativeElement as HTMLElement | undefined;
            const details=el?.closest('details');
            if(details) details.open=true;
            form.scrollToField(field,{block:'center',focus:true});
          });
        }
        throw error;
      });const raw = form.getFieldsValue(true);try{assertAgentDocumentTools(raw.document_tools,agentType,raw.planner_mode,agent?.main_workflow_id,selectedModel,raw.model_config_id,raw.model_config_version);}catch(e){showIssue('config','#agent-document-tools');throw e;}requireAgentModelContract(raw,fields);if(raw.planner_mode==='model'){if(!selectedModel){showIssue('config','#agent-model');throw Error('请在「配置」中选择可用模型。没找到时，先打开模型管理添加模型，再回来刷新。');}const problems=modelIssues(selectedModel,{model_parameters:raw.model_parameters,context_budget:raw.context_budget,bindings});if(problems.length){
        const limits=problems[0].includes('上下文');
        showIssue('config',limits?'#agent-limits':'#agent-model',true);
        throw Error(problems.join(' '));
      }}
      const missing=bindings.findIndex(b=>!b.plugin_version_id||!b.tool_id||!b.connection_id);
      if(missing!==-1){
        showIssue('plugins','#agent-binding-'+missing);
        const b=bindings[missing];
        const label=!b.plugin_version_id?'插件版本':!b.tool_id?'工具':'连接';
        throw Error('第 '+(missing+1)+' 个工具还没选择'+label+'。请补全，暂时不用也可以移除这一项。');
      }
      const submittedDraft=agentDraftFingerprint({values:raw,agentType,bindings,toolSettings,knowledge,dataResources});
      const tools = await Promise.all(bindings.map(async (b,i) => ({binding_id:await bindingId(b as Binding),parameter_mode:toolSettings[i]?.parameter_mode||'automatic',enabled:toolSettings[i]?.enabled!==false,fixed_arguments:fixedArguments(i)})));
      const values={...raw,data_resources:dataResources,agent_type:agentType,main_workflow_id:agentType==='advanced'?agent?.main_workflow_id||null:null,model_config_id:raw.model_config_id||null,bindings,suggested_questions:raw.suggested_questions_text.split('\n').map((v:string)=>v.trim()).filter(Boolean),tool_settings:tools,knowledge_resources:knowledge.map(resource_id=>({resource_id,enabled:true}))};
      const saved=await send(agent?.id?`/agents/${agent.id}`:'/agents',supportedAgentPayload(values,fields),agent?.id?'PUT':'POST');setAgent({...saved,access:agent?.access,publication:agent?.publication});draftBaseline.current=submittedDraft;setDirty(false);setDebugResult(undefined);updateUrl(agentUrl(saved.id,fullPage),true);try{await load();}catch{void message.warning('草稿已保存，项目列表暂时没有更新。返回列表后点「刷新」即可。');}return saved;
  }
  async function save(){await act('save',async()=>{const firstSave=!agent?.id;const saved=await persistAgent();modal.success({title:agentType==='advanced'?'工作流配置已保存':'智能体配置已保存',centered:true,okText:firstSave&&agentType==='advanced'?'继续编排':'知道了',onOk:()=>{if(firstSave&&agentType==='advanced'){setFullPage(true);setStudioTab('workflow');updateUrl(agentUrl(saved.id,true));}}});});}
  async function publishAgent(audience:Audience){
    if(!agent?.id)throw Error('请先点右上角的「保存草稿」');
    const saved=dirty?await persistAgent():agent;
    const version=await send(`/agents/${saved.id}/publish`,audience);
    setAgent(current=>current?.id===saved.id?{...current,status:'published',publication:version.publication}:current);
    setAgentVersions(current=>[...current.filter(item=>item.id!==version.id),version]);
    void load().catch(error=>setError(formatError(error)));
    return version;
  }
  async function confirmPublication(audience:Audience){
    busyRef.current='publish';setBusy('publish');
    try{await publishAgent(audience);message.success('智能体已发布');}
    finally{busyRef.current='';setBusy('');}
  }
  async function debug() {
    if (!agent?.id) return;
    setDebugResult(undefined); setDebugFailure(undefined); setDebugSent(debugPrompt); setRun(undefined);
    await act('debug', async () => {
      try { const value=await send(`/agents/${agent.id}/debug`, { prompt: debugPrompt, inputs: debugInputs }); if(value.id && value.status)setRun(value);else if(value.run_id)setRun(await request(`/runs/${value.run_id}`));else setDebugResult(value);setStudioTab('debug'); }
      catch (e) { setDebugFailure((e as Json).details); throw e; }
    });
  }
  async function inspectVersions() { if (!agent?.id) return; await act('versions', async () => { const [v, r] = await Promise.all([list(`/agents/${agent.id}/versions`), list(`/agents/${agent.id}/references`)]); setAgentVersions(v); setReferences(r); setVersionOpen(true); }); }
  function changeSettings(index: number, value: Json) { setToolSettings(items => items.map((item, i) => i === index ? { ...item, ...value } : item)); setDirty(true); setDebugResult(undefined); }
  useEffect(()=>{if(!run?.id||!['queued','running'].includes(run.status))return;let stale=false;const timer=setInterval(async()=>{try{const value=await request(`/runs/${run.id}`);if(!stale)setRun(value);}catch(e){if(!stale)setError(formatError(e));}},1200);return()=>{stale=true;clearInterval(timer);};},[run?.id,run?.status]);
  const mayReadRuns = session.user.permissions?.includes('page.runs');
  const assets:Json[]=[...agents,...workflows.filter(flow=>!agents.some(a=>a.main_workflow_id===flow.id)).map(flow=>({...flow,standalone_workflow:true}))];
  const shown = assets.filter(a => (kindFilter==='all'||(kindFilter==='workflow')===!!a.standalone_workflow)
    && `${a.name} ${a.description||''}`.toLowerCase().includes(search.trim().toLowerCase()));
  const creationChoice=<Modal className="create-asset" width={760} centered title="新建" open={createOpen} footer={null} onCancel={()=>{setCreateOpen(false);if(new URLSearchParams(location.search).has('create'))updateUrl('?page=agents',true);}}><div className="ai-type-choices">{(['simple','advanced'] as const).map(type=><button key={type} disabled={type==='simple'&&(configLoading||!supports('agent_type'))} onMouseEnter={()=>{if(type==='advanced')void loadWorkflowStudio().catch(()=>{});}} onClick={()=>{setCreateOpen(false);if(type==='advanced')openStandalone(null);else void open(undefined,true,'simple');}}>{type==='simple'?<RobotOutlined/>:<NodeIndexOutlined/>}<h3>{type==='simple'?'智能体':'工作流'}</h3><p>{type==='simple'?'适合对话问答、资料整理等单项任务。':'把查数据、判断条件和审批串成一个流程。'}</p></button>)}<button onClick={()=>{setCreateOpen(false);void open(undefined,true,'advanced');}}><RobotOutlined/><h3>带工作流的智能体</h3><p>先保存智能体，再关联或复制一个工作流。</p></button></div><section aria-label="创建消息工作流"><MessageWorkflowCreate registry={messageRegistry} disabled={permissionsChecking||Boolean(busy)} onCreate={draft=>{const kind=messageKinds.find(item=>draft.nodes.some(node=>node.type===`trigger_${item.type}`))?.type;if(!kind)throw Error('消息入口类型无效');setCreateOpen(false);openStandalone(null,true,kind);}}/>{messageRegistryError&&<p role="alert">{messageRegistryError}<Button onClick={()=>void loadMessageRegistry()}>重试消息入口目录</Button></p>}</section>{!configLoading&&!supports('agent_type')&&<p className="hint">当前服务尚未提供 AI 类型配置，请等待模块更新后刷新。</p>}</Modal>;
  if(standalone!==undefined)return <div className="agent-canvas-page"><WorkflowStudio key={standaloneCreationNonce} initialMessageKind={standaloneMessageKind} onCancelLoading={cancelOpening} fullPage parentGuardsNavigation onOpenApplicationApi={openApplicationApi} createOnOpen={standalone===null} workflowId={standalone} identityKey={String(currentIdentityEpoch())} canReadRuns={mayReadRuns===true} canManageModels={!!session.user.id} onBack={backFromCanvas} onLeaveGuardChange={registerLeaveGuard} onWorkflowChange={id=>{setStandalone(id);updateUrl(`?page=agents&workflow=${encodeURIComponent(id)}&view=canvas`,true);void load().catch(e=>setError(formatError(e)));}} onPublished={()=>void load().catch(e=>setError(formatError(e)))} onNavigate={onNavigate}/></div>;
  if(initialLoading||busy==='open')return <section className="workflow-code-loading" role="status"><Button onClick={cancelOpening}>返回AI工作室</Button><h2>正在读取工作空间</h2><Skeleton active paragraph={{rows:6}}/></section>;
  if(editor&&fullPage)return <div className="agent-canvas-page"><ErrorBanner error={error}/>{agentType==='advanced'&&agent?.id?<WorkflowStudio onCancelLoading={cancelOpening} key={`${currentIdentityEpoch()}:${agent.id}`} fullPage embedded parentGuardsNavigation onOpenApplicationApi={openApplicationApi} canReadRuns={mayReadRuns===true} canManageModels={!!session.user.id} agentType="advanced" initialAgent={agent} agentId={agent.id} agentName={agent.name} workflowId={agent.main_workflow_id} identityKey={String(currentIdentityEpoch())} publishedVersion={agentVersions.at(-1)?.version} onBack={backFromCanvas} onLeaveGuardChange={registerLeaveGuard} onWorkflowChange={id=>{setAgent(current=>({...current,main_workflow_id:id}));void load().catch(e=>setError(formatError(e)));}} onDirtyChange={setWorkflowDirty} onPublish={publishAgent} onNavigate={onNavigate}/>:<section className="panel"><h1>这个 AI 使用简单配置</h1><p>简单 AI 不需要工作流画布。</p><Button onClick={()=>{setFullPage(false);updateUrl(agentUrl(agent?.id||'new'));}}>返回配置</Button></section>}</div>;
  if (!editor) return <>{creationChoice}<PageTitle eyebrow="AGENT LIBRARY" title={menuLabels.agents} description="选择项目继续编辑，或打开运行记录查看结果。" action={<Space><AssetRecycleBin onRestore={load}/><Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建</Button></Space>} /><ErrorBanner error={error} />{editor&&submissionPending&&<Space wrap>
        <span className="hint">如果提交过运行，先核对运行记录。保存草稿时网络中断，请先在新标签页查看项目列表。</span>
        {agent?.id&&mayReadRuns&&<a target="_blank" rel="noopener noreferrer" href={runHref({kind:'agent',id:agent.id})}>查看记录</a>}
        <a target="_blank" rel="noopener noreferrer" href="?page=agents">查看项目</a>
        <Button size="small" onClick={()=>{setSubmissionPending(false);setError('');}}>我已核对，继续编辑</Button>
      </Space>}{agent?.skill_bindings?.length>0&&<Alert type="warning" message="旧Skill绑定应用当前不受支持" description="原配置和历史记录保留；当前不能发布或执行，也不会静默丢弃旧绑定。"/>}<div className="catalog-toolbar yai-catalog">
    <div className="yai-segments" role="group" aria-label="项目类型">
      {(['all','agent','workflow'] as const).map((v,i)=><button key={v} type="button" aria-pressed={kindFilter===v} onClick={()=>setKindFilter(v)}>{['全部','智能体','工作流'][i]}</button>)}
    </div><Input className="search-field" prefix={<SearchOutlined />} aria-label="搜索智能体或工作流" placeholder="搜索名称或业务说明" allowClear value={search} onChange={e => setSearch(e.target.value)} /><span className="subtle">{catalogLoaded?`${shown.length} 个项目`:'等待加载目录'}</span><Button loading={busy === 'load'} onClick={() => act('load', load)}>刷新</Button></div><div className="agent-card-grid">{shown.map(a => <div className="archivable-agent-card" key={a.id}><button type="button" className="glass-card agent-card" disabled={a.access?.read===false} title={a.access?.read===false?'仅目录可见，没有读取权限':undefined} onMouseEnter={()=>{if(a.standalone_workflow||isWorkflowAsset(a))void loadWorkflowStudio().catch(()=>{});}} onClick={()=>a.standalone_workflow?openStandalone(a.id):open(a.id,true,'simple',isWorkflowAsset(a))} style={{ textAlign: 'left' }}><div className="agent-card-head"><span className="resource-icon purple"><RobotOutlined /></span><Tag className="agent-type-badge"  bordered={false} color={a.planner_mode === 'model' ? 'purple' : 'green'}>{a.standalone_workflow?'工作流':isWorkflowAsset(a)?'带工作流的智能体':'智能体'}</Tag></div><h3>{a.name}</h3><p>{a.metadata_only?'仅目录可见':a.description||''}</p><div className="agent-card-foot"><span>{a.standalone_workflow?`${a.nodes?.length||0} 个节点`:`${a.bindings?.length||0} 个工具绑定`}</span><PublicationBadges value={a.publication}/></div></button>{mayReadRuns && a.access?.read!==false && <Button className="project-history" type="text" icon={<HistoryOutlined/>} href={runHref({kind:a.standalone_workflow?'workflow':'agent',id:a.id})}>运行记录</Button>}{a.access?.edit===true&&<ArchiveAssetButton kind={a.standalone_workflow?'workflow':'agent'} id={a.id} disabled={Boolean(busy)} onArchive={load}/>}</div>)}</div>{catalogLoaded && !shown.length && <section className="panel yai-no-projects"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={assets.length?'没有匹配的项目':'还没有项目，先创建一个智能体或工作流。'}>
      {assets.length?<Button onClick={()=>{setSearch('');setKindFilter('all');}}>清除筛选</Button>:<Button type="primary" onClick={()=>setCreateOpen(true)}>创建第一个项目</Button>}
    </Empty></section>}</>;
  return <>
    {publicationOpen&&<PublicationDialog kind="agent" value={agent?.publication} onClose={()=>setPublicationOpen(false)} onPublish={confirmPublication}/>}
    <div className="studio-topbar"><div className="studio-identity"><Button type="text" aria-label={`返回${menuLabels.agents}`} icon={<ArrowLeftOutlined />} onClick={async () => { if (await canLeave()===true) { dirtyRef.current=false;setDirty(false);setEditor(false); updateUrl('?page=agents'); } }} /><span className="resource-icon purple"><RobotOutlined /></span><div><h1>{agent?.name || (agentType==='advanced'?'新建工作流':'新建智能体')}</h1><p>{dirty ? '有未保存修改' : agent?.id ? '配置已保存' : '尚未编辑'} · {canEdit?(selectedModel?'已配置模型':'尚未选择模型'):'只读权限'}</p></div></div><Space wrap>{mayReadRuns && agent?.id && <Button onClick={()=>onNavigate(runHref({kind:'agent',id:agent.id}))}>运行记录</Button>}<Button icon={<SaveOutlined />} loading={busy === 'save'} disabled={!canEdit||!!busy||submissionPending||configLoading||!!contractError} onClick={save}>保存草稿</Button><Button icon={<ExperimentOutlined />} disabled={!canExecute||!!busy} onClick={()=>{setStudioTab('debug');requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('textarea[aria-label="智能体调试问题"]')?.focus());}}>真实测试</Button>{openApplicationApi&&<Button disabled={!agent?.id||!!busy} onClick={()=>{if(agent?.id)openApplicationApi({kind:'agent',id:agent.id});}}>API调用</Button>}<Button disabled={!agent?.id || !route('versions')} onClick={inspectVersions}>版本</Button><Button type="primary" disabled={!canEdit||!!busy||submissionPending||!agent?.id || workflowDirty || !route('publish')} loading={busy === 'publish'} onClick={()=>!busy&&setPublicationOpen(true)}>发布版本</Button></Space></div>
    <ErrorBanner error={error} />{editor&&submissionPending&&<Space wrap>
        <span className="hint">如果提交过运行，先核对运行记录。保存草稿时网络中断，请先在新标签页查看项目列表。</span>
        {agent?.id&&mayReadRuns&&<a target="_blank" rel="noopener noreferrer" href={runHref({kind:'agent',id:agent.id})}>查看记录</a>}
        <a target="_blank" rel="noopener noreferrer" href="?page=agents">查看项目</a>
        <Button size="small" onClick={()=>{setSubmissionPending(false);setError('');}}>我已核对，继续编辑</Button>
      </Space>}{agent?.skill_bindings?.length>0&&<Alert type="warning" message="旧Skill绑定应用当前不受支持" description="原配置和历史记录保留；当前不能发布或执行，也不会静默丢弃旧绑定。"/>}{configLoading&&<Alert type="info" message="配置与资源目录正在加载，可先查看当前智能体。"/>}{contractError && <Alert type="warning" message="智能体设置暂时无法加载" description="请重新加载设置后再保存。" action={<Button onClick={()=>void loadConfig()}>重新读取配置</Button>} />}<Tabs activeKey={studioTab} onChange={async next=>{if(studioTab==='workflow'&&leaveGuard.current&&await leaveGuard.current()!==true)return;if(next==='workflow'&&agent?.id&&!dirty){await showCanvas();return;}setStudioTab(next);}} items={[{key:'config',label:'配置'},{key:'knowledge',label:'知识与数据'},{key:'plugins',label:'插件'},...(agentType==='advanced'?[{key:'workflow',label:'工作流'}]:[]),{key:'debug',label:'调试'},{key:'publish',label:'发布'}]}/>
    {studioTab==='workflow'&&agentType==='advanced'&&<section className="panel"><h2>工作流</h2><p>在大屏画布中编排节点、检查变量并调试运行。</p><Space wrap><Button type="primary" disabled={!agent?.id||dirty} onClick={showCanvas}>打开大屏画布</Button>{agent?.id&&!dirty&&<a className="ant-btn" href={agentUrl(agent.id,true)} target="_blank" rel="noopener noreferrer">在新标签页打开</a>}</Space>{(!agent?.id||dirty)&&<p className="hint">先点右上角的「保存草稿」，再打开画布。</p>}</section>}
    {studioTab==='publish'&&<section className="panel"><h2>发布与使用</h2>
        <p className="hint">{!agent?.id?'先保存草稿，然后在「调试」里试一试。':dirty?'这份草稿有修改。发布时会先保存修改，当前使用者仍会使用原版本。':'确认测试结果后，在右上角选择「发布版本」并决定谁可以使用。'} 之后只改草稿不会影响已发布的版本。</p>
        <Space wrap>{(agent?.publication?.status==='published'||agent?.status==='published')&&canExecute&&hasPermission(session.user,'page.workbench')&&<Button onClick={()=>onNavigate('?page=workbench&project='+encodeURIComponent(agent.id))}>使用已发布版本</Button>}
        <Button disabled={!agent?.id||!route('versions')} onClick={inspectVersions}>查看历史版本</Button></Space></section>}
    <div className={`studio-grid agent-mode-${studioTab}`}><div className="studio-config"><Form disabled={!canEdit} form={form} layout="vertical" onValuesChange={() => { setDirty(true); setDebugResult(undefined); }}>
      <section className="config-section" id="agent-identity"><h2><SettingOutlined />基础信息</h2><Form.Item name="name" label="智能体名称" rules={[{ required: true,whitespace:true,message:'请给智能体起一个名字，方便在工作台找到它。' }]}><Input placeholder="例如：资料整理助手" /></Form.Item><Form.Item name="description" label="业务说明"><Input.TextArea rows={2} placeholder="这个助手能帮谁解决什么问题？例如，帮财务检查报销凭证是否齐全。" /></Form.Item></section>
      <section className="config-section" id="agent-model"><h2><RobotOutlined />使用模型<span className="section-chip">{selectedModel ? '已选择可用模型' : '选择已接入的模型'}</span></h2><div className="field-grid"><Form.Item name="planner_mode" label="运行方式" hidden={plannerMode!=='demo'}><Select options={[{value:'model',label:'已配置模型'},...(plannerMode==='demo'?[{value:'demo',label:'尚未配置正式模型',disabled:true}]:[])]} /></Form.Item><Form.Item name="model_config_id" label="模型" getValueFromEvent={(model:ModelChoice)=>model.id}><ModelPicker version={modelVersion} canManage={!!session.user.id} onManage={()=>onNavigate('models')} onResolved={setSelectedModel} onChange={model=>{form.setFieldValue('planner_mode','model');form.setFieldValue('model_config_version',model.config_version);setDirty(true);}}/></Form.Item><Form.Item name="model_config_version" hidden><Input/></Form.Item></div><details className="yai-tuning"><summary>调整回答风格和长度</summary><div className="field-grid"><Form.Item name={['model_parameters', 'temperature']} label="回答随机性"><InputNumber min={0} max={2} step={0.1} disabled={!supports('model_parameters')||!modelParameterAllowed(selectedModel,'temperature')} style={{ width: '100%' }} /></Form.Item><Form.Item name={['model_parameters', 'max_tokens']} label="最大输出 Token"><InputNumber min={1} max={Math.min(393216,selectedModel?.max_output_tokens||4096)} disabled={!supports('model_parameters')||!modelParameterAllowed(selectedModel,'max_tokens')} style={{ width: '100%' }} /></Form.Item></div></details>{modelIssues(selectedModel,{model_parameters:modelParameters,context_budget:contextBudget,bindings}).length>0&&<Alert type="warning" message="所选模型不支持部分参数" description={modelIssues(selectedModel,{model_parameters:modelParameters,context_budget:contextBudget,bindings}).join(' ')} action={<Button size="small" onClick={()=>{form.setFieldValue('model_parameters',Object.fromEntries(Object.entries(form.getFieldValue('model_parameters')||{}).filter(([key])=>modelParameterAllowed(selectedModel,key))));setDirty(true);}}>移除不支持的参数</Button>}/>}</section>
      <section className="config-section" id="agent-instructions"><h2>工作指令<span className="section-chip">{supports('system_prompt') ? '告诉助手怎么做' : '当前版本不可编辑'}</span></h2><Form.Item name="system_prompt"><Input.TextArea rows={6} disabled={!supports('system_prompt')} placeholder="告诉智能体要完成什么、参考哪些资料、如何回答。例如：对照报销制度核对单据，列出不符的项目和依据。" /></Form.Item></section>
      <section className="config-section" id="agent-inputs"><details className="yai-optional"><summary>设置输入变量</summary><Form.Item name="input_schema" label="需要收集的信息"><AgentParameterEditor value={emptyInput} readOnly={!supports('input_schema')} onChange={()=>{}}/></Form.Item><p className="hint">日常提问可以留空。需要单独填写日期、金额等信息时，再添加字段。已有字段可改显示名。请勿填写密钥、身份或服务地址。</p><Select aria-label="选择输入变量引用" placeholder="选择变量，插入到系统提示词" value={undefined} style={{width:'100%'}} options={parameterReferences(inputSchema)} onChange={value=>{const field=parameterReferences(inputSchema).find(item=>item.value===value);if(field){form.setFieldValue('system_prompt',`${form.getFieldValue('system_prompt')||''}\n使用输入变量 ${field.reference}（${field.label}）。`);setDirty(true);}}}/><p className="hint">选好后，工作指令中会插入字段名称。运行时会使用用户实际填写的内容。</p></details></section>
      {(supports('document_tools')||documentTools!==undefined)&&<section className="config-section" id="agent-document-tools"><h2>文档生成工具<span className="section-chip">按需选择</span></h2><Form.Item name="document_tools"><AgentDocumentTools agentType={agentType} plannerMode={plannerMode} mainWorkflow={agent?.main_workflow_id} model={selectedModel} modelId={configuredModelId} modelVersion={modelVersion} fieldSupported={supports('document_tools')} disabled={!!busy}/></Form.Item></section>}
      <section className="config-section" id="agent-tools"><h2>工具与服务连接<span className="section-chip">按需添加</span></h2>{bindings.map((b, i) => <div className="tool-binding-card" id={'agent-binding-'+i} key={i}><div className="tool-binding-card-head"><span>工具 {String(i + 1).padStart(2, '0')}</span><Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`移除工具绑定 ${i + 1}`} onClick={() => { setBindings(items => items.filter((_, index) => i !== index)); setToolSettings(items => items.filter((_, index) => i !== index)); setDirty(true); }} /></div><BindingFields versions={versions} connections={connections} binding={b} onChange={value => { setBindings(items => items.map((item, index) => index === i ? value : item)); setDirty(true); setDebugResult(undefined); }} />{supports('tool_settings') && <><div className="toolbar" style={{ marginTop: 12 }}><Select aria-label={`工具 ${i + 1} 参数模式`} value={toolSettings[i]?.parameter_mode || 'automatic'} onChange={parameter_mode => changeSettings(i, { parameter_mode })} options={[{ value: 'automatic', label: '自动选择业务参数' }, { value: 'fixed', label: '固定业务参数' }]} /><Select value={toolSettings[i]?.enabled !== false} onChange={enabled => changeSettings(i, { enabled })} options={[{ value: true, label: '启用工具' }, { value: false, label: '停用工具' }]} /></div>{toolSettings[i]?.parameter_mode === 'fixed' && <Input.TextArea aria-label={`工具 ${i + 1} 固定参数`} rows={3} value={toolSettings[i]?.fixed_arguments_text || '{}'} onChange={e => changeSettings(i, { fixed_arguments_text: e.target.value })} />}</>}</div>)}<Button icon={<PlusOutlined />} onClick={() => { setBindings(items => [...items, {}]); setToolSettings(items => [...items, { parameter_mode: 'automatic', enabled: true, fixed_arguments_text: '{}' }]); setDirty(true); }}>添加工具绑定</Button><p className="hint">依次选择插件版本、工具和连接。保存后只使用选好的版本。{hasPermission(session.user,'page.plugins')&&<a href="?page=plugins" target="_blank" rel="noopener noreferrer">另开页面配置插件</a>} <Button type="link" loading={configLoading} onClick={()=>void loadConfig()}>刷新工具</Button></p></section>
      <section className="config-section" id="agent-knowledge"><h2><BookOutlined />知识资源<span className="section-chip">按需添加</span></h2><Select aria-label="知识资源" mode="multiple" showSearch optionFilterProp="label" style={{ width: '100%' }} placeholder="选择已导入资料" value={knowledge} disabled={!supports('knowledge_resources')} onChange={value => { setKnowledge(value); setDirty(true); }} options={documents.map(d => ({ value: d.id, label: d.filename || d.name || d.id }))} /><p className="hint">{supports('knowledge_resources') ? '选择助手回答时可以查阅的资料。每个人只能查看自己有权访问的内容。' : '当前版本暂时不能添加知识资料。'}{supports('knowledge_resources')&&hasPermission(session.user,'page.knowledge')&&<><a target="_blank" rel="noopener noreferrer" href="?page=data&section=knowledge">另开页面上传资料</a> <Button type="link" loading={configLoading} onClick={()=>void loadConfig()}>刷新资料</Button></>}</p>{supports('data_resources')&&<><h3>可查询的数据表</h3><AgentDataResources value={dataResources} onChange={value=>{setDataResources(value);setDirty(true);}}/></>}</section>
      <section className="config-section" id="agent-experience"><h2><MessageOutlined />开场与建议问题<span className="section-chip">可选</span></h2><Form.Item name="opening_message" label="开场白"><Input.TextArea rows={2} disabled={!supports('opening_message')} /></Form.Item><Form.Item name="suggested_questions_text" label="建议问题（每行一个）"><Input.TextArea rows={3} disabled={!supports('suggested_questions')} /></Form.Item></section>
      <section className="config-section" id="agent-limits"><details className="yai-optional"><summary>设置输出格式和运行限制</summary><div className="field-grid"><Form.Item name="max_rounds" label="最多调用工具的轮数"><InputNumber min={1} max={8} disabled={!supports('max_rounds')} style={{ width: '100%' }} /></Form.Item><Form.Item name="context_budget" label="可参考的内容长度（令牌数）"><InputNumber min={512} max={1048576} step={512} disabled={!supports('context_budget')} style={{ width: '100%' }} /></Form.Item></div><Form.Item name="output_schema" label="结构化输出参数"><AgentParameterEditor value={{type:'object'}} readOnly={!supports('output_schema')} onChange={()=>{}}/></Form.Item><p className="hint">需要固定格式的结果时，在此添加输出字段。</p></details></section>
    </Form></div>
    <aside className="panel studio-debug"><div className="debug-heading"><h2>调试与预览</h2><Tag bordered={false} color="purple">真实调用</Tag></div>{agent?.opening_message && !debugSent && <div className="debug-bubble">{agent.opening_message}</div>}{!debugSent && <div className="debug-empty"><RobotOutlined /><h3>试着问一个问题</h3><p>先保存草稿，再输入问题。测试会实际调用模型和已选的工具，可能产生费用。</p></div>}{debugSent && <div className="debug-bubble user">{debugSent}</div>}{debugResult && <><div className="debug-bubble"><Tag color={debugResult.mode === 'demo' ? 'green' : 'purple'}>{debugResult.mode === 'demo' ? '演示规划模式' : '模型模式'}</Tag><p>{typeof debugResult.decision_summary === 'string' ? debugResult.decision_summary : JSON.stringify(debugResult.decision_summary)}</p>{debugResult.warnings?.map((w: unknown, i: number) => <div className="hint" key={i}>{typeof w === 'string' ? w : JSON.stringify(w)}</div>)}</div><Timeline items={(debugResult.tool_executions || []).map((t: Json, i: number) => ({ children: <div><strong>{t.tool_id || t.binding?.tool_id || `工具调用 ${i + 1}`}</strong><Collapse ghost size="small" items={[{ key: i, label: '查看输入、结果与耗时', children: <JsonView value={cleanValue(t)} /> }]} /></div> }))} /><Collapse ghost items={[{ key: 'output', label: '查看完整返回内容', children: <JsonView value={cleanValue(debugResult)} /> }]} /></>} {run && <>
        <div className="panel-heading"><Status value={run.status}/>
          {mayReadRuns && <Button size="small" href={runHref(agent?.id ? {kind:'agent',id:agent.id} : undefined,run.id)}
            target="_blank" rel="noopener noreferrer">查看本次运行</Button>}</div>
        {run.error && <ErrorBanner error={formatError(run.error)}/>}
        <RunReport run={run}/>
        <details className="subtle"><summary>查看运行编号</summary>{run.id}</details>
      </>}
      {debugFailure && <Collapse ghost items={[{ key: 0, label: "查看失败详情", children: <JsonView value={cleanValue(debugFailure)} /> }]} />}<div className="debug-input"><Input.TextArea aria-label="智能体调试问题" value={debugPrompt} onChange={e => { setDebugPrompt(e.target.value); setDebugResult(undefined); }} rows={3} />{Object.keys(inputSchema?.properties||{}).length>0&&<Collapse ghost size="small" style={{ marginTop: 8 }} items={[{ key: 'inputs', label: '填写输入变量', children: <ParameterValue schema={inputSchema} value={debugInputs} onChange={value=>{setDebugInputs(value as Json);setDebugResult(undefined);}}/> }]} />}<div className="toolbar" style={{ margin: '14px 0 0' }}><Button type="primary" disabled={!canExecute||!agent?.id||dirty||!route('debug')||!debugPrompt.trim()||!!busy||submissionPending} loading={busy === 'debug'} onClick={debug}>发送真实调试</Button><Button disabled={!canExecute||!agent?.id||dirty||!debugPrompt.trim()||!!busy||submissionPending} loading={busy === 'run'} onClick={() => act('run', async () => { setRun(undefined); setRun(await send('/runs', { agent_id: agent?.id, message:{type:'text',text:debugPrompt}, ...(supports('input_schema') ? { inputs: debugInputs } : {}) })); })}>运行智能体</Button></div><p className="hint">{!canExecute?'你可以查看设置。测试和运行需要项目的使用权限。':dirty||!agent?.id?'请先点「保存草稿」，再发送测试问题。':!debugPrompt.trim()?'先输入一个测试问题。':!route('debug')?'这个版本不支持单独调试。点「运行智能体」会实际执行任务。':'先用「发送真实调试」检查回答和工具调用。点「运行智能体」会另起一次完整运行。两种方式均可能产生费用。'}</p>{(agent?.suggested_questions || []).map((q: string) => <button className="example" key={q} onClick={() => setDebugPrompt(q)}>{q}</button>)}</div></aside></div>
    <Drawer open={versionOpen} onClose={() => setVersionOpen(false)} width="min(900px, calc(100vw - 20px))" title="智能体版本与引用"><Table<Json> rowKey="id" dataSource={agentVersions.slice().reverse()} pagination={false} columns={[{ title: '版本', render: (_, v) => <Tag>v{v.version}</Tag> }, { title: '发布时间', dataIndex: 'created_at', render: time }, { title: '版本 ID', dataIndex: 'id' }, { title: '配置', render: (_, v) => <Collapse ghost size="small" items={[{ key: v.id, label: '查看当时的设置', children: <JsonView value={v} /> }]} /> }]} /><div className="panel-heading" style={{ marginTop: 25 }}><h2>引用关系</h2></div><JsonView value={references} /></Drawer>
  </>;
}
