'use client';
import {Drawer} from 'antd';
import {ApartmentOutlined, AppstoreAddOutlined, AuditOutlined, BlockOutlined, BookOutlined, CloudServerOutlined, CloseOutlined, ExperimentOutlined, HistoryOutlined, MenuOutlined, PartitionOutlined, TeamOutlined} from '@ant-design/icons';
import WorkspaceShortcuts from './workspace-frame';
import WorkspaceNavigation from './workspace-navigation';
import motion from './workspace-navigation.module.css';
import { menuLabels } from '@/lib/ui-labels';
import { Fragment, useEffect, useRef, useState, type ComponentType } from 'react';
import { Alert, App, Badge, Button, Tag } from 'antd';
import { DashboardOutlined, DatabaseOutlined, FileTextOutlined, LinkOutlined, LogoutOutlined, ReloadOutlined, RobotOutlined, SafetyCertificateOutlined, UserOutlined } from '@ant-design/icons';
import { currentIdentityEpoch, Json, request, sanitizeAccessDenial, type AccessDenialDiagnostic } from '@/lib/api';
import { createNavigationGate, firstAllowed, workspaceHref, workspaceHistory } from '@/lib/navigation';
import AuthGate, { useSession } from './auth-gate';
import PageErrorBoundary from './page-error-boundary';
import { SupportReference } from './shared';
import { runFilters,runHref,runListPage,selectedRunAsset } from '@/lib/run-links';
import { canOpenPage } from '@/lib/permissions';
import { errorMessage } from '@/lib/errors';
function deferPage<Props extends object>(importPage:()=>Promise<{default:ComponentType<Props>}>){
  let component:ComponentType<Props>|undefined;
  let pending:Promise<ComponentType<Props>>|undefined;
  const preload=()=>pending??=importPage().then(module=>component=module.default).catch(error=>{
    pending=undefined;
    throw error;
  });
  function WorkspacePage(props:Props){
    const [loaded,setLoaded]=useState(()=>component);
    const [failure,setFailure]=useState<{error:unknown}>();
    const ready=component??loaded;
    useEffect(()=>{
      if(ready)return;
      let active=true;
      void preload().then(Component=>{if(active)setLoaded(()=>Component);},
        error=>{if(active)setFailure({error});});
      return()=>{active=false;};
    },[ready]);
    if(failure)throw failure.error;
    if(!ready)return <section className="panel bootstrap-state" role="status"><span className="loading-orbit"/><p>正在打开页面…</p></section>;
    const Page=ready;
    return <Page {...props}/>;
  }
  return Object.assign(WorkspacePage,{preload});
}

const HomeWorkspace = deferPage(() => import('./home-workspace'));
const Workbench = deferPage(() => import('./workbench'));
const DataHub = deferPage(() => import('./data-hub'));
const PluginCenter = deferPage(() => import('./plugin-center'));
const Agents = deferPage(() => import('./agents'));
const Runs = deferPage<{onNavigate?:(page:string)=>unknown}>(() => import('./runs'));
const ApplicationApiPage = deferPage(() => import('./application-api-page'));
const ApprovalInbox = deferPage(() => import('./approval-inbox'));
const Accounts = deferPage(() => import('./accounts'));
const Roles = deferPage(() => import('./roles'));
const BuiltinAgents = deferPage(() => import('./builtin-agents'));
const ModelManagement = deferPage(() => import('./model-management'));
const PlatformAccess = deferPage(() => import('./platform-access'));
const ApiDocumentation = deferPage(() => import('./api-documentation'));
const AssetApiAccess = deferPage(() => import('./asset-api-access'));
const WorkspaceLogs = deferPage(() => import('./workspace-logs'));
const pageModules = {
  'workbench': HomeWorkspace.preload,
  'finance-sample': Workbench.preload,
  'data': DataHub.preload,
  'plugins': PluginCenter.preload,
  'agents': Agents.preload,
  'runs': Runs.preload,
  'applications': ApplicationApiPage.preload,
  'approvals': ApprovalInbox.preload,
  'accounts': Accounts.preload,
  'roles': Roles.preload,
  'chunker-settings': BuiltinAgents.preload,
  'models': ModelManagement.preload,
  'platform-access': PlatformAccess.preload,
  'api-docs': ApiDocumentation.preload,
  'asset-api': AssetApiAccess.preload,
  'workspace-logs': WorkspaceLogs.preload,
};

const workspaceGroup = '工作空间';
const resourcesGroup = '资源与运行';
const adminGroup = '管理';
const pages = [
  { id: 'workbench', group: workspaceGroup,  title: menuLabels.workbench, icon: <DashboardOutlined /> },
  { id: 'agents', group: workspaceGroup,  title: menuLabels.agents, icon: <ApartmentOutlined /> },
  { id: 'data', group: workspaceGroup,  title: menuLabels.data, icon: <DatabaseOutlined /> },
  { id: 'plugins', group: resourcesGroup,  title: menuLabels.plugins, icon: <LinkOutlined /> },
  { id: 'models', group: resourcesGroup,  title: menuLabels.models, icon: <BlockOutlined /> },
  { id: 'runs', group: resourcesGroup,  title: menuLabels.runs, icon: <HistoryOutlined /> },
  { id: 'approvals', group: resourcesGroup,  title: menuLabels.approvals, icon: <AuditOutlined /> },
  {id: 'api-docs', group: resourcesGroup, title:'接口文档',icon:<BookOutlined/>},
  {id: 'platform-access', group: adminGroup, title:'平台 API 与空间',icon:<CloudServerOutlined/>},
  {id: 'asset-api', group: adminGroup, title:'API 接入配置',icon:<LinkOutlined/>},
  { id: 'applications', group: adminGroup,  title: menuLabels.applications, icon: <LinkOutlined /> },
  { id: 'accounts', group: adminGroup,  title: menuLabels.accounts, icon: <TeamOutlined /> },
  { id: 'chunker-settings', group: adminGroup,  title:'知识切片配置', icon:<PartitionOutlined/> },
  { id: 'roles', group: adminGroup,  title: menuLabels.roles, icon: <SafetyCertificateOutlined /> },
  { id: 'workspace-logs', group: adminGroup,  title: '系统日志', icon: <FileTextOutlined /> },
];
export default function Console() { return <AuthGate><ConsoleBody /></AuthGate>; }
function ConsoleBody() {
  const { session, logout, permissionsChecking } = useSession();
  const historyRef=useRef<ReturnType<typeof workspaceHistory>|null>(null);const navigation=useRef(createNavigationGate(currentIdentityEpoch));
  const [dataEpoch,setDataEpoch]=useState(0);
  const [accessLost,setAccessLost]=useState(false);
  const [accessDiagnostic,setAccessDiagnostic]=useState<AccessDenialDiagnostic>();
  useEffect(()=>{const denied=(event:Event)=>{navigation.current.cancel();setAccessDiagnostic(sanitizeAccessDenial((event as CustomEvent).detail));setAccessLost(true);};const clear=()=>setAccessDiagnostic(undefined);window.addEventListener('zhangpu:access-denied',denied);window.addEventListener('zhangpu:session-expired',clear);window.addEventListener('zhangpu:permissions-changed',clear);return()=>{window.removeEventListener('zhangpu:access-denied',denied);window.removeEventListener('zhangpu:session-expired',clear);window.removeEventListener('zhangpu:permissions-changed',clear);};},[]);
  useEffect(()=>setAccessDiagnostic(undefined),[session.user.id]);
  useEffect(()=>{const changed=(event:Event)=>{
    if(new URLSearchParams(location.search).get('page')!=='accounts')setDataEpoch(value=>value+1);
    const reason=(event as CustomEvent).detail;
    if(reason==='role')void notices.success('角色权限已保存');
    if(reason==='grant')void notices.success('数据授权已保存');
  };window.addEventListener('zhangpu:data-policy-changed',changed);return()=>window.removeEventListener('zhangpu:data-policy-changed',changed);},[]);
  const [page, setPage] = useState<string>();const [canvas,setCanvas]=useState(false);const [workbenchKey,setWorkbenchKey]=useState('');
  const [runsKey,setRunsKey]=useState(""); const [cap, setCap] = useState<Json>(); const [error, setError] = useState(''); const [checking, setChecking] = useState(true);
  const notices=App.useApp().message;
  const entries=pages.map(item=>item.id);
  const landing=firstAllowed(entries,id=>canOpenPage(session.user,id));
  const label=(id?:string)=>pages.find(item=>item.id===id)?.title;
  const content=useRef<HTMLElement>(null);
  const requestId=useRef(0);
  const [refreshing,setRefreshing]=useState(false);
  async function load(initial=false){
    const ticket=++requestId.current;
    setRefreshing(true);
    try{
      const next=await request('/capabilities');
      if(ticket!==requestId.current)return;
      setCap(next);
      setError('');
      if(!initial)void notices.success('服务已连接，当前页面已保留。');
    }catch(e){
      if(ticket===requestId.current)setError(errorMessage(e));
    }finally{
      if(ticket===requestId.current){setChecking(false);setRefreshing(false);}
    }
  }
  function readRoute(target:string){
    setAccessDiagnostic(undefined);
    const query=new URL(target,location.href).searchParams;
    const p=query.get('page');
    setWorkbenchKey(p==='workbench'?query.get('project')||'':'');
    setRunsKey(p==='runs'?query.toString():'');
    setCanvas(p==='runs'&&!!query.get('run')||(p==='agents'||p==='workflows')&&(query.get('view')==='canvas'||!!query.get('workflow')));
    setPage(p==='workflows'?'agents':p==='finance-sample'||entries.includes(p||'')?p!:(landing||'workbench'));
  }
  async function checkLeave(){
    const checks:Promise<unknown>[]=[];
    const event=new CustomEvent('zhangpu:before-navigation',{cancelable:true,detail:{
      waitUntil:(result:unknown)=>checks.push(Promise.resolve(result)),
    }});
    if(!window.dispatchEvent(event)){
      void notices.info('请先完成当前操作，或关闭正在编辑的窗口。');
      return false;
    }
    return (await Promise.all(checks)).every(allowed=>allowed===true);
  }
  function acceptRoute(target:string){
    readRoute(target);
    setAccessLost(false);
    window.dispatchEvent(new CustomEvent('zhangpu:route-accepted',{detail:{url:target}}));
  }
  function navigationError(){
    void notices.error('暂时无法离开当前页面。请保存正在编辑的内容后再试。');
  }
  useEffect(()=>{
    const context=workspaceHistory(window,String(performance.timeOrigin));
    historyRef.current=context;
    const query=new URLSearchParams(location.search);
    if(query.get('page')==='workflows'){
      context.write(workspaceHref(location.search,entries)!,true);
    }else if(!query.get('page')&&landing){
      query.set('page',landing);
      context.write('?'+query.toString(),true);
    }else if(query.get('page')&&!workspaceHref(location.search,entries)&&landing){
      context.write('?page='+landing,true);
      void notices.info('这个页面已经变更，已为你打开'+label(landing)+'。');
    }
    readRoute(context.current());
    const read=(event:Event)=>{
      const {replace=false,filters=false}=(event as CustomEvent).detail||{};
      context.adopt(replace);
      if(!filters)readRoute(context.current());
    };
    const pop=()=>void context.pop(target=>navigation.current.run(target,checkLeave,()=>{}),acceptRoute).catch(navigationError);
    void load(true);
    window.addEventListener('popstate',pop);
    window.addEventListener('zhangpu:navigation',read);
    return()=>{
      requestId.current++;
      navigation.current.cancel();
      window.removeEventListener('popstate',pop);
      window.removeEventListener('zhangpu:navigation',read);
    };
  },[]);
  useEffect(()=>{if(content.current)content.current.scrollTop=0;},[page,canvas,runsKey]);
  async function navigate(p:string){
    if(permissionsChecking)return;
    const target=workspaceHref(p,entries);
    if(!target){void notices.info('没有找到这项功能，请从侧栏选择。');return;}
    if(target===location.search&&!accessLost){
      if(content.current)content.current.scrollTop=0;
      return;
    }
    try{
      await navigation.current.run(target,checkLeave,url=>{
        historyRef.current?.write(url);
        acceptRoute(url);
      });
    }catch{navigationError();}
  }
  async function signOut(){
    try{await navigation.current.run('logout',checkLeave,()=>void logout());}
    catch{navigationError();}
  }
  function followLink(event:React.MouseEvent<HTMLElement>){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    const link=event.target instanceof Element?event.target.closest('a[href]'):null;
    if(!(link instanceof HTMLAnchorElement)||link.target||link.hasAttribute('download')||
       link.origin!==location.origin||link.pathname!==location.pathname||!link.search.startsWith('?page='))return;
    event.preventDefault();
    void navigate(link.search);
  }
  function warmPage(id:string){
    if(permissionsChecking||!canOpenPage(session.user,id))return;
    const loadModule=pageModules[id as keyof typeof pageModules];
    if(loadModule)void loadModule().catch(()=>{});
  }
  useEffect(()=>{
    if(!page||checking||permissionsChecking||accessLost||error)return;
    const preload=()=>{for(const id of ['workbench','agents','data'] as const){
      if(id!==page&&canOpenPage(session.user,id))void pageModules[id]().catch(()=>{});
    }};
    const timeout=window.setTimeout(()=>{
      if('requestIdleCallback' in window)idle=window.requestIdleCallback(preload,{timeout:1000});
      else preload();
    },500);
    let idle:number|undefined;
    return()=>{window.clearTimeout(timeout);if(idle!==undefined)window.cancelIdleCallback(idle);};
  },[page,checking,permissionsChecking,accessLost,error,session.user]);
  const allowed=!!page&&canOpenPage(session.user,page);const fullCanvas=canvas&&allowed&&!accessLost&&!!cap;
  const [drawer,showDrawer]=useState(false);
  const [compact,setCompact]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 860px)');
    function resize(){setCompact(media.matches);showDrawer(false);}
    resize();
    media.addEventListener('change',resize);
    return ()=>media.removeEventListener('change',resize);
  },[]);
  useEffect(()=>{showDrawer(false);},[page,fullCanvas,permissionsChecking]);
  const menu=pages.filter(p=>p.id!=='asset-api'&&p.id!=='applications'&&!permissionsChecking&&canOpenPage(session.user,p.id)&&(p.id!=='applications'||cap?.application_api?.enabled===true));
  if(!permissionsChecking&&canOpenPage(session.user,'finance-sample'))
    menu.push({id:'finance-sample',group:adminGroup,title:'财务分析样例',icon:<ExperimentOutlined/>});
  const displayName=String(session.user.display_name || session.user.username || '我的账号');
  const canManageAccount=!permissionsChecking&&canOpenPage(session.user,'accounts');
  const profile=<><span className="rail-avatar" aria-hidden="true">{Array.from(displayName||'Y')[0]}</span><span>{displayName}</span></>;
  const rail=<aside className="sidebar" aria-label="工作空间导航">
    <div className="rail-brand">
      <a className="brand" href={`/?page=${landing||"workbench"}`}
        onClick={e=>{showDrawer(false);followLink(e);}} aria-label={`返回${label(landing)||"工作台"}`}>
        <span className="brand-mark">Y</span><span className="brand-name">Yai</span>
      </a>
      {compact&&<Button type="text" aria-label="关闭菜单" icon={<CloseOutlined/>} onClick={()=>showDrawer(false)}/>}
    </div>
    <WorkspaceNavigation items={menu} selected={page||''} onIntent={warmPage}
      onNavigate={id=>{showDrawer(false);void navigate(id);}}/>
    <div className="sidebar-bottom">
      {canManageAccount?<button type="button" className="rail-profile" title="账号与登录" aria-label={displayName+'，账号与登录'}
        onClick={()=>{showDrawer(false);void navigate('accounts');}}>{profile}</button>:<div className="rail-profile">{profile}</div>}
      <Button aria-label="退出登录" title="退出登录" type="text" icon={<LogoutOutlined/>} onClick={()=>{showDrawer(false);void signOut();}}/>
    </div>
  </aside>;
  const denialReference=<SupportReference value={accessDiagnostic?.request_id}/>;
  return <div data-area={page} className={fullCanvas?'shell canvas-shell':'shell'}>
    {compact ? <Drawer placement="left" width="min(88vw,300px)" open={drawer&&!fullCanvas}
      rootClassName="mobile-rail" closable={false} onClose={()=>showDrawer(false)} aria-label="工作空间导航">{rail}</Drawer>:rail}
    <div className="main"><header className="topbar"><div className="top-trail">{compact&&<Button type="text" icon={<MenuOutlined/>} aria-label="打开菜单" aria-expanded={drawer} onClick={()=>showDrawer(true)}/>}<span className="top-workspace">{session.workspace?.name || '我的工作空间'}</span> <span className="top-slash" aria-hidden="true">/</span> <strong>{pages.find(p => p.id === page)?.title || '财务分析样例'}</strong></div><div className="top-right"><WorkspaceShortcuts canKnowledge={canOpenPage(session.user,'knowledge')} canDatabase={canOpenPage(session.user,'databases')} items={menu} disabled={permissionsChecking} onNavigate={id=>void navigate(id)}/><Badge status={checking ? 'processing' : error ? 'error' : 'success'} text={checking ? '检查服务中' : error ? '服务连接失败' : '服务已连接'} /><Button aria-label="刷新服务状态" title="只检查服务连接，保留当前输入" loading={refreshing} type="text" icon={<ReloadOutlined />} onClick={() => void load()} /></div></header>
    <main className="content" ref={content} onClick={followLink} tabIndex={0} aria-label={`${pages.find(p=>p.id===page)?.title||'工作空间'}内容`}>{!page||checking ? <section className="panel bootstrap-state" role="status"><span className="loading-orbit"/><h1>正在准备工作空间</h1><p>正在确认可以使用的功能…</p></section> : error && !cap ? <Alert type="error" showIcon message="服务连接未完成" description={error} action={<Button onClick={() => void load()}>重新连接</Button>} /> : <>
      {error&&cap&&<Alert type="warning" showIcon message="暂时无法确认服务状态，已保留当前页面" description={error}
        action={<Button loading={refreshing} onClick={()=>void load()}>重新检查</Button>}/>}
      {permissionsChecking&&<section className="panel" role="status">正在重新确认访问权限…</section>}<div hidden={permissionsChecking} style={{display:permissionsChecking?'none':'contents'}}>
      {!allowed ? <section className="panel" role="alert"><h1>当前账号无法进入此页面</h1><p>请确认登录的账号和工作空间。如果需要使用此功能，请联系管理员。</p>
        {landing&&<Button onClick={()=>void navigate(landing)}>前往{label(landing)}</Button>}{denialReference}</section> : accessLost ? <section className="panel" role="alert"><h1>当前内容已无法访问</h1><p>访问范围已变化或内容已移除，先前加载的资料已清空。</p>{denialReference}<Button onClick={()=>void navigate(page==='runs' && new URLSearchParams(location.search).has('run') ? runHref(selectedRunAsset(location.search),undefined,runListPage(location.search),runFilters(location.search))
        : page==='asset-api' ? (canOpenPage(session.user,'agents')?'agents':landing||'workbench') : page==='data'?`?page=data&section=${new URLSearchParams(location.search).get('section')==='databases'?'databases':'knowledge'}`:`?page=${page}`)}>{page==='asset-api'?'返回可用页面':'返回列表重新加载'}</Button></section> : <>
      <Fragment key={dataEpoch}><div key={page} className={fullCanvas?motion.canvasFrame:motion.pageFrame}><App key={page} component={false}><PageErrorBoundary>{page === 'workbench' && <HomeWorkspace key={workbenchKey} onNavigate={navigate}/>}{page === 'finance-sample' && <Workbench onNavigate={navigate} />}{page === 'data' && <DataHub onNavigate={navigate} />}{page === 'plugins' && <PluginCenter onNavigate={navigate}/>}{page === 'agents' && <Agents onNavigate={navigate} modelConfigured={!!cap?.model_configured} />}{page === 'runs' && <Runs key={runsKey} onNavigate={navigate} />}{page === 'approvals' && <ApprovalInbox/>}{page === 'accounts' && <Accounts />}{page === 'roles' && <Roles />}{page==='chunker-settings'&&<BuiltinAgents onNavigate={navigate}/>}{page==='platform-access'&&<PlatformAccess onNavigate={navigate}/>}{page==="api-docs"&&<ApiDocumentation/>}{page==='asset-api'&&<AssetApiAccess onNavigate={navigate}/>}{page === 'models' && <ModelManagement />}{page==='workspace-logs'&&<WorkspaceLogs/>}{page === 'applications' && (cap?.application_api?.enabled===true?<ApplicationApiPage />:<Alert type="info" message="暂时无法使用 API 接入，请联系管理员启用此功能。"/>)}</PageErrorBoundary></App></div></Fragment></>}</div>
    </>}</main></div>
  </div>;
}
