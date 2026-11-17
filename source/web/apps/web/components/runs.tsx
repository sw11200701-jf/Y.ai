'use client';
import { menuLabels } from '@/lib/ui-labels';
import { formatError, errorMessage, type FormattedError } from '@/lib/errors';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Collapse, Empty, Space, Table, Tag, Timeline } from 'antd';
import { ReloadOutlined, StopOutlined } from '@ant-design/icons';
import { Json, list, request, send, time, currentIdentityEpoch } from '@/lib/api';
import { Artifacts, ErrorBanner, JsonView, PageTitle, Status } from './shared';
import DatasetResult from './dataset-result';
import RunRetentionSummary from './run-retention-summary';
import { PresentationResult } from './workflow-studio/presentation-result';
import {useSession} from './auth-gate';
import {runHref, runInScope, selectedRunAsset} from '@/lib/run-links';
import RunEventLinks from './run-event-links';
export default function Runs({onNavigate}:{onNavigate?:(page:string)=>unknown}={}) {
  const {session,permissionsChecking}=useSession();
  const scope = typeof window === 'undefined' ? undefined : selectedRunAsset(location.search);
  const filter = scope ? '?' + new URLSearchParams({[scope.kind + '_id']: scope.id}).toString() : '';
  const scopeName = scope?.kind === 'workflow' ? '工作流' : '智能体';
  const [assetName, setAssetName] = useState('');
  useEffect(() => {
    setAssetName('');
    if (!scope || permissionsChecking) return;
    const controller = new AbortController();
    const path = scope.kind === 'workflow' ? '/workflows/' : '/agents/';
    request(path + encodeURIComponent(scope.id), {signal: controller.signal}).then(value => {
      if (!controller.signal.aborted && typeof value.name === 'string') setAssetName(value.name);
    }).catch(() => {});
    return () => controller.abort();
  }, [filter, session.user.id, session.workspace?.id, permissionsChecking]);
  const [runs, setRuns] = useState<Json[]>([]); const [selected, setSelected] = useState<Json>(); const [events, setEvents] = useState<Json[]>([]); const [artifacts, setArtifacts] = useState<Json[]>([]); const [dataset, setDataset] = useState<Json>(); const [error, setError] = useState<string|FormattedError>(''); const [loading, setLoading] = useState(false);
  const [controlBusy,setControlBusy]=useState('');const [listLoading,setListLoading]=useState(true),[listReady,setListReady]=useState(false);
  const alive=useRef(true),reads=useRef(0),lists=useRef(0),control=useRef(false),poll=useRef(false);
  function clear(){reads.current++;lists.current++;setRuns([]);setSelected(undefined);setEvents([]);setArtifacts([]);setDataset(undefined);setControlBusy('');}
  async function load() {const ticket=++lists.current,epoch=currentIdentityEpoch();setListLoading(true);setError('');try {const r=await list('/runs' + filter);if(alive.current&&ticket===lists.current&&epoch===currentIdentityEpoch()){setRuns(r.slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))));setListReady(true);}}catch(e){if(alive.current&&ticket===lists.current&&epoch===currentIdentityEpoch()){clear();setListReady(false);setListLoading(false);setError(formatError(e));}}finally{if(alive.current&&ticket===lists.current&&epoch===currentIdentityEpoch())setListLoading(false);}}
  async function detail(id:string,quiet=false){
    const ticket=++reads.current,epoch=currentIdentityEpoch();const current=()=>alive.current&&ticket===reads.current&&epoch===currentIdentityEpoch();
    if(!quiet){setError('');setLoading(true);setSelected(undefined);setEvents([]);setArtifacts([]);setDataset(undefined);}
    try{
      const safe=encodeURIComponent(id);const [r,e,a]=await Promise.all([request(`/runs/${safe}`),list(`/runs/${safe}/events`),list(`/runs/${safe}/artifacts`)]);
      if (scope && !runInScope(r, scope)) throw Error('此运行不属于当前资产');
      const d=r.dataset_id?await request(`/datasets/${encodeURIComponent(r.dataset_id)}`):undefined;
      if(current()){setSelected(r);setEvents(e);setArtifacts(a);setDataset(d);}
    }catch(e){if(current()){setSelected(undefined);setEvents([]);setArtifacts([]);setDataset(undefined);setError(formatError(e));}}
    finally{if(current())setLoading(false);}
  }
  async function act(action:'resume'|'cancel'){
    if(!selected||control.current||selected.capabilities?.[action==='resume'?'can_resume':'can_cancel']!==true)return;
    const id=selected.id,epoch=currentIdentityEpoch();control.current=true;const version=++reads.current;setControlBusy(action);setError('');
    try{const value=await send(`/runs/${encodeURIComponent(id)}/${action}`);if(value.id!==id)throw Error('运行标识不一致，请刷新核对');if(alive.current&&epoch===currentIdentityEpoch()&&reads.current===version){await detail(id);await load();}}
    catch(e){if(alive.current&&epoch===currentIdentityEpoch()&&reads.current===version){setSelected(undefined);setEvents([]);setArtifacts([]);setDataset(undefined);setError(formatError(e));}}
    finally{control.current=false;if(alive.current&&epoch===currentIdentityEpoch())setControlBusy('');}
  }
  useEffect(()=>{alive.current=true;clear();if(!permissionsChecking)void load();const id=new URLSearchParams(location.search).get('run');if(!permissionsChecking&&id&&/^[A-Za-z0-9_-]{1,160}$/.test(id))void detail(id);
    const reset=()=>{clear();setLoading(false);setListReady(false);setListLoading(true);};const leave=(event:Event)=>{if(control.current)event.preventDefault();};
    window.addEventListener('zhangpu:permissions-changed',reset);window.addEventListener('zhangpu:data-policy-changed',reset);window.addEventListener('zhangpu:session-expired',reset);window.addEventListener('zhangpu:before-navigation',leave);
    return()=>{alive.current=false;reads.current++;lists.current++;window.removeEventListener('zhangpu:permissions-changed',reset);window.removeEventListener('zhangpu:data-policy-changed',reset);window.removeEventListener('zhangpu:session-expired',reset);window.removeEventListener('zhangpu:before-navigation',leave);};
  },[session.user.id,session.workspace?.id,permissionsChecking,filter]);
  useEffect(()=>{if(!selected||!['queued','running','resuming','waiting_approval','paused'].includes(selected.status))return;const id=selected.id;
    const timer=setInterval(async()=>{if(control.current||poll.current)return;poll.current=true;try{await detail(id,true);}finally{poll.current=false;}},1500);return()=>clearInterval(timer);
  },[selected?.id,selected?.status]);
  return <><PageTitle eyebrow="RUNS & REPORTS" title={scope ? scopeName + (selected ? '运行详情' : '运行记录') : menuLabels.runs} description={scope ? assetName || scope.id : '查看每一次真实执行的状态、节点事件、脱敏调用结果和报告产物。'} action={<Space wrap>{scope ? <>{selected && <a href={runHref(scope)}>返回运行列表</a>}<a href={runHref()}>全部运行</a></> : <RunRetentionSummary/>}<Button disabled={Boolean(controlBusy)} icon={<ReloadOutlined />} onClick={() => { void load(); if (selected) void detail(selected.id); }}>刷新记录</Button>{onNavigate&&session.user.permissions?.includes("runs.approve")&&<Button onClick={()=>onNavigate("approvals")}>待我审批</Button>}</Space>} /><ErrorBanner error={error} />{(!scope || !selected) && <section className="panel"><div className="panel-heading"><h2>运行记录</h2><small>{listLoading?'正在读取':listReady?`${runs.length} 次真实运行`:'记录未能读取'}</small></div><Table rowKey="id" size="middle" dataSource={runs} loading={listLoading||loading} locale={{emptyText:listReady?'暂无运行记录':'记录尚未加载，请点击刷新记录'}} rowClassName={r => r.id === selected?.id ? 'run-selected' : ''} pagination={{ pageSize: 6 }} columns={[{ title: '运行编号', dataIndex: 'id', render: (v, r) => <div><Button type="link" style={{ padding: 0 }} disabled={r.metadata_only===true} onClick={() => { if (scope) window.location.assign(runHref(scope,r.id)); else void detail(r.id); }}>{v}</Button>{r.metadata_only&&<Tag>仅状态 · 内容权限已变化</Tag>}</div> }, { title: '状态', dataIndex: 'status', render: v => <Status value={v} /> }, { title: '模式', dataIndex: 'mode', render: v => <Tag>{v === 'demo' ? '流程执行' : '真实模型'}</Tag> }, { title: '开始时间', dataIndex: 'created_at', render: time }, { title: '报告', dataIndex: 'artifact_ids', render: v => `${v?.length || 0} 份` }]} /></section>}{selected ? <><div className="run-summary">{selected.status === "waiting_approval" && selected.capabilities?.can_resume === true ? <Tag color="blue">审批已通过，待继续</Tag> : <Status value={selected.status} />}{selected.workflow_snapshot?.name && <strong>{selected.workflow_snapshot.name}</strong>}<code>{selected.id}</code>{selected.capabilities?.can_resume===true&&<Button type="primary" disabled={Boolean(controlBusy)} loading={controlBusy==='resume'} onClick={()=>void act('resume')}>继续此运行</Button>}{selected.capabilities?.can_cancel===true&&<Button danger size="small" disabled={Boolean(controlBusy)} loading={controlBusy==='cancel'} icon={<StopOutlined/>} onClick={()=>void act('cancel')}>取消运行</Button>}</div>{selected.status==="waiting_approval"&&<Alert type="info" showIcon message={selected.capabilities?.can_resume === true ? "审批已通过" : "等待审批"} description={selected.capabilities?.can_resume === true ? "点击「继续此运行」执行后续节点。" : "审批人在「待我审批」逐项处理。"}/>}{selected.error && <Alert type="error" showIcon message={selected.error.code || '运行失败'} description={selected.error.message} />}<RunEventLinks run={selected} events={events}/><div className="two-column equal"><section className="panel"><div className="panel-heading"><h2>节点事件</h2><small>按后端事件序号排列</small></div><Timeline items={events.map(e => ({ color: e.status === 'failed' ? 'red' : e.status === 'succeeded' ? 'green' : 'gray', children: <div><Space><Tag>{String(e.sequence).padStart(2, '0')}</Tag><strong>{e.node_id?.startsWith('semantic:')?(e.node_id.includes(':finalize')?'保存完整草稿':e.node_id.includes(':summary_')?'整文归纳':e.node_id.includes(':format:')?'格式纠正':'原文分批处理'):e.node_id || '运行'}</strong><span>{({ 'node.started': '节点开始', 'node.completed': '节点完成', 'node.failed': '节点失败', 'run.queued': '进入队列', 'run.started': '开始执行', 'run.completed': '运行完成', 'run.failed': '运行失败', 'run.cancelled': '运行取消', 'execution.step_started':'模型步骤开始','execution.step_completed':'模型步骤完成','execution.step_failed':'模型步骤失败' } as Record<string, string>)[e.type] || e.type}</span></Space><div className="subtle" style={{ margin: '6px 0' }}>{time(e.created_at)}</div>{Object.keys(e.data || {}).length > 0 && <Collapse size="small" ghost items={[{ key: e.sequence, label: '查看脱敏节点结果', children: <JsonView value={e.data} /> }]} />}</div> }))} /></section><div><section className="panel"><div className="panel-heading"><h2>本次运行文件</h2><small>文件以本次运行登记和当前读取权限为准</small></div><Artifacts items={artifacts} runId={selected.id} onError={setError} /></section><section className="panel"><div className="panel-heading"><h2>执行配置快照</h2></div><Collapse ghost items={[{ key: 'run', label: '请求、绑定版本与流程快照', children: <JsonView value={selected} /> }]} /><p className="hint">记录来自真实运行 API；不包含连接明文凭据。模型模式以该次运行记录为准。</p></section></div></div>{Object.keys(selected.outputs || {}).length > 0 && <section className="panel"><div className="panel-heading"><h2>实际运行输出</h2><small>来自本次变量与节点输出</small></div>{selected.presentations?.length?<PresentationResult items={selected.presentations}/>:<JsonView value={selected.outputs} />}</section>}{dataset && <DatasetResult dataset={dataset} chartSpec={selected.chart_spec} />}</> : !scope && <section className="panel"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择一条运行记录，查看节点事件与报告" /></section>}</>;
}
