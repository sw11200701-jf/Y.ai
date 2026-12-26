'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Popconfirm, Space, Tag } from 'antd';
import { ArrowLeftOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import { currentIdentityEpoch, list, request, time, type Json } from '@/lib/api';
import { menuLabels } from '@/lib/ui-labels';
import { formatError, type FormattedError } from '@/lib/errors';
import { canOpenPage } from '@/lib/permissions';
import {conversationChoices} from '@/lib/conversation-home';
import { approvalHref, runFilters, runHref, runListPage, selectedRunAsset, type RunAsset } from '@/lib/run-links';
import { useSession } from './auth-gate';
import { Artifacts, ErrorBanner, PageTitle, Status, SupportReference } from './shared';
import RunReport from './run-report';
import DatasetResult from './dataset-result';
import RunCanvas from './run-canvas';
import RunDirectory from './run-directory';
import RunRetentionSummary from './run-retention-summary';
import RunEventLinks from './run-event-links';
import RunHistory from './run-history';
import { useRunRecord } from './use-run-record';
import styles from './run-canvas.module.css';

type Navigation = {onNavigate?:(page:string)=>unknown};
type PageProps = Navigation & {scope?: RunAsset; user: Json};
const compactEvents = false;

function RunList({scope,user,onNavigate}: PageProps) {
  const [runs,setRuns] = useState<Json[]>([]);
  const [error,setError] = useState<FormattedError>();
  const [loading,setLoading] = useState(true);
  const [ready,setReady] = useState(false);
  const [assetName,setAssetName] = useState('');
  const controller = useRef<AbortController | undefined>(undefined);
  const kind = scope?.kind, id = scope?.id;
  const load = useCallback(async () => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    const {signal} = next;
    const epoch = currentIdentityEpoch();
    const valid = () => !signal.aborted && currentIdentityEpoch() === epoch;
    const filter = kind && id ? '?' + new URLSearchParams({[kind + '_id']:id}) : '';
    setLoading(true); setError(undefined);
    try {
      const result = await list('/runs' + filter, {signal});
      if (!valid()) return;
      setRuns(result.slice().sort((a,b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))));
      setReady(true);
      const name = result.find(r => r.source_asset?.name)?.source_asset?.name;
      if (kind && id && name) setAssetName(name);
      if (kind && id && !name && canOpenPage(user,'agents')) {
        const path = kind === 'workflow' ? '/workflows/' : '/agents/';
        void request(path + encodeURIComponent(id), {signal}).then(value => {
          if (valid() && typeof value.name === 'string') setAssetName(value.name);
        }).catch(() => {});
      }
    } catch (cause) {
      if (valid()) { setRuns([]);setReady(false);setError(formatError(cause)); }
    } finally { if (valid()) setLoading(false); }
  },[kind,id,user]);
  useEffect(() => {
    void load();
    const reset = () => {
      controller.current?.abort();setRuns([]);setAssetName('');setLoading(false);setReady(false);
      setError({message:'访问权限已变化，请刷新记录。'});
    };
    const events = ['zhangpu:permissions-changed','zhangpu:data-policy-changed','zhangpu:session-expired'];
    events.forEach(name => window.addEventListener(name,reset));
    return () => {controller.current?.abort(); events.forEach(name => window.removeEventListener(name,reset));};
  },[load]);
  const label = kind === 'workflow' ? '工作流' : '智能体';
  return <>
    <PageTitle eyebrow="RUNS & REPORTS" title={scope ? label + '运行记录' : menuLabels.runs}
      description={scope ? assetName : '选择一条记录，查看当时的处理步骤和结果。'}
      action={<Space wrap>
        {scope && canOpenPage(user,'agents') && <Button icon={<ArrowLeftOutlined/>} href="?page=agents">返回 AI 工作室</Button>}
        {scope ? <a href={runHref()}>全部运行</a> : <RunRetentionSummary/>}
        <Button loading={loading} icon={<ReloadOutlined/>} onClick={()=>void load()}>刷新记录</Button>
        {onNavigate && canOpenPage(user,'approvals') && <Button onClick={()=>onNavigate('approvals')}>待我审批</Button>}
      </Space>}/>
    <ErrorBanner error={error}/>
    <section className="panel">
      <div className="panel-heading"><h2>{scope ? '本项目的运行' : '最近的任务'}</h2>
        <small>{loading ? '正在读取' : ready ? runs.length + ' 次运行' : '记录未能读取'}</small></div>
      {!loading&&ready&&!error&&!runs.length&&canOpenPage(user,'workbench')&&
        <Button type="primary" href="?page=workbench">去工作台</Button>}
      <RunDirectory onNavigate={onNavigate} runs={runs} scope={scope} assetName={assetName} loading={loading} ready={ready}/>
    </section>
  </>;
}

function Notice({run,user,onNavigate}: Navigation & {run:Json; user:Json}) {
  const canContinue = run.capabilities?.can_resume === true;
  const canApprove = run.capabilities?.can_approve === true && canOpenPage(user,'approvals');
  if (run.status === 'waiting_approval') return <div className={styles.warning} role="status">
    {canContinue ? '审批已通过，点击“继续运行”完成后续步骤。' : canApprove ? '这一步需要你审批，处理后再继续。' : '正在等待指定的审批人处理。'}
    {canApprove && !canContinue && onNavigate && <Button type="link" size="small" onClick={() => onNavigate(approvalHref(run.id,location.search))}>去审批</Button>}
  </div>;
  if (run.status === 'paused' && !run.error) return <div className={styles.warning} role="status">
    {canContinue ? '处理已暂停，确认后可以继续运行。' : '处理已暂停，请联系任务发起人核对。'}</div>;
  if (!run.error && !['failed','interrupted','outcome_unknown'].includes(run.status)) return null;
  const issue = formatError({...run.error,code:run.status === 'outcome_unknown' ? 'OUTCOME_UNKNOWN' : run.error?.code,
    request_id:run.error?.request_id || run.error?.details?.request_id || run.request_id,
    message:run.error?.message || '这次运行没有完成，可以在画布里查看停在哪一步。'});
  return <div className={styles.warning} role="alert"><span>{run.status === 'outcome_unknown' ? '暂时还不能确认这次操作的结果。请点“刷新记录”核对进度，避免重复提交。' : issue.message}</span><SupportReference value={issue.request_id}/></div>;
}

// An old run does not grant execution rights. Offer a new task only when the
// original project is still published and usable by the current account.
function NewTask({id,kind}:{id:string;kind:string}){
  const [available,setAvailable]=useState(false);
  useEffect(()=>{
    const controller=new AbortController(),epoch=currentIdentityEpoch();
    void list('/agents/conversations',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])}).then(items=>{
      if(controller.signal.aborted||epoch!==currentIdentityEpoch())return;
      setAvailable(conversationChoices(items).some(item=>item.id===id&&item.kind===kind&&item.access?.execute===true));
    }).catch(()=>{ /* An unavailable shortcut must not obscure the saved result. */ });
    return ()=>controller.abort();
  },[id,kind]);
  return available?<Button type="link" size="small" href={'?page=workbench&project='+encodeURIComponent(id)}
    title="在工作台打开当前可用的版本，填写后再发送">用这个项目开始新任务</Button>:null;
}

function RunDetail({id,scope,user,onNavigate}: PageProps & {id:string}) {
  const {run,events,files,dataset,error,setError,busy,missing,read,refresh,act,action} = useRunRecord(id,scope,compactEvents);
  const [tab,setTab] = useState(()=>new URLSearchParams(location.search).get('view')==='results'?'results':'canvas');
  function showTab(next:string){
    setTab(next);
    const query=new URLSearchParams(location.search);
    if(next==='results')query.set('view','results');else query.delete('view');
    history.replaceState(history.state,'','?'+query);
    window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:true,filters:true}}));
  }
  const back = runHref(scope,undefined,runListPage(location.search),runFilters(location.search));
  const kind = run?.source_asset?.kind || scope?.kind || (run?.request?.agent_id || run?.request?.draft_agent_id ? 'agent' : 'workflow');
  const name = run?.source_asset?.name || run?.workflow_snapshot?.name;
  const outputs = run?.outputs;
  const results = run?.presentations?.length || Object.keys(outputs || {}).length || files.length || dataset;
  const allowed = !!run && !run.metadata_only;
  const resume = allowed && run.capabilities?.can_resume === true;
  const cancel = allowed && run.capabilities?.can_cancel === true;
  return <div className={styles.detail}>
    <header className={styles.top}>
      <Button href={back} disabled={Boolean(action)} icon={<ArrowLeftOutlined/>}>返回运行列表</Button>
      <div className={styles.identity}>
        <h1 title={name}>{name || '运行详情'}</h1>
        {run && <span>{kind === 'agent' ? '智能体' : '工作流'} · {time(run.created_at)}</span>}
      </div>
      {run && (run.status === 'waiting_approval' && resume ? <Tag color="blue">已通过审批</Tag> : <Status value={run.status}/>)}
      <div className={styles.actions}>
        {resume && <Button type="primary" disabled={Boolean(action)} loading={action==='resume'} onClick={()=>void act('resume')}>继续运行</Button>}
        {cancel && <Popconfirm title="确定要取消这次运行吗？" description="已完成的步骤不会撤销，尚未执行的步骤将停止。"
          onConfirm={()=>act('cancel')} okText="确认取消运行" cancelText="保持运行" okButtonProps={{danger:true}}>
          <Button danger disabled={Boolean(action)} loading={action==='cancel'} icon={<StopOutlined/>}>取消运行</Button>
        </Popconfirm>}
        <Button disabled={Boolean(action)} loading={busy} icon={<ReloadOutlined/>} onClick={()=>void read()}>刷新记录</Button>
      </div>
    </header>
    {error && <div className={styles.headerError}><ErrorBanner error={error}/></div>}
    {!run && busy && <div className={styles.empty} role="status">正在打开这次运行…</div>}
    {!run && !busy && <div className={styles.empty}>可以刷新记录，或返回列表选择其他运行。</div>}
    {run && !allowed && <Alert type="info" showIcon message="当前账号只能查看运行状态，无法打开处理内容。"/>}
    {run && allowed && <>
      <Notice run={run} user={user} onNavigate={onNavigate}/>
      {missing.length > 0 && <div className={styles.warning} role="alert">{missing.join('、')}暂时没能读到。其他内容仍可查看。
        <Button type="link" size="small" disabled={busy||Boolean(action)} onClick={()=>void read()}>重新读取</Button></div>}
      <nav className={styles.tabs} aria-label="运行详情">
        {[['canvas','运行画布'],['results','运行结果'],['more','详细记录']].map(([key,title]) =>
          <button type="button" key={key} aria-pressed={tab===key} onClick={()=>showTab(key)}>{title}</button>)}
      </nav>
      <div className={styles.views}>
        <div className={styles.stage} data-hidden={tab!=='canvas'} aria-hidden={tab!=='canvas'} inert={tab!=='canvas'}>
          <RunCanvas key={id} run={run} events={events} refresh={refresh}/>
        </div>
        {tab === 'results' && <div className={styles.scroll} tabIndex={0} aria-label="运行结果">
          <section className="panel">
            <div className="panel-heading"><h2>运行结果</h2>
              {run.status==='succeeded'&&!run.source_asset?.temporary&&run.source_asset?.id&&canOpenPage(user,'workbench')&&
                <NewTask key={run.source_asset.id} id={run.source_asset.id} kind={kind}/>}
            </div>
            {!results && <p>{busy ? '正在读取结果…' : run.status === 'succeeded' ? '没有单独保存最终结果。可点开画布中的步骤查看。'
              : '还没有最终结果。可回到画布查看当前进度。'}</p>}
            {Boolean(run.presentations?.length || Object.keys(outputs || {}).length) && <RunReport run={run}/>}
            {files.length > 0 && <Artifacts items={files} runId={id} onError={message=>setError(formatError(message))}/>}
            {dataset && <DatasetResult dataset={dataset} chartSpec={run.chart_spec}/>}
          </section>
        </div>}
        {tab === 'more' && <div className={styles.scroll} tabIndex={0} aria-label="详细记录">
          <section className="panel"><h2>本次运行</h2><p>运行编号　<code>{run.id}</code></p>
            <p>开始时间　{time(run.created_at)}</p></section>
          <RunHistory key={id} run={run} events={events}/>
          <RunEventLinks run={run} events={events}/>
        </div>}
      </div>
    </>}
  </div>;
}

export default function Runs({onNavigate}: Navigation = {}) {
  const {session,permissionsChecking} = useSession();
  if (permissionsChecking || typeof window === 'undefined') return null;
  const scope = selectedRunAsset(location.search);
  const id = new URLSearchParams(location.search).get('run');
  const identity = [session.user.id,session.workspace?.id,scope?.kind,scope?.id,id].join('/');
  const props = {scope, user:session.user, onNavigate};
  return id !== null ? <RunDetail key={identity} {...props} id={id}/> : <RunList key={identity} {...props}/>;
}
