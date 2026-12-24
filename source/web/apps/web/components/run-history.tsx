'use client';

import { Button, Collapse, Pagination, Space, Tag } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { request, time, type Json } from '@/lib/api';
import { errorMessage, formatError, type FormattedError } from '@/lib/errors';
import { cleanValue } from '@/lib/workflow/history-values';
import { stepName } from '@/lib/workflow/history-graph';
import { nodeStatusLabels, runOverview, type RunNodeGroup } from '@/lib/workflow/run-overview';
import type { RunEventPage, StudioEvent } from '@/lib/workflow/types';
import { ErrorBanner, JsonView } from './shared';
import styles from './run-history.module.css';

const eventLabels: Record<string, string> = {
  'node.started': '节点开始', 'node.completed': '节点完成', 'node.failed': '节点失败', 'node.skipped': '分支跳过',
  'run.queued': '进入队列', 'run.started': '开始执行', 'run.completed': '运行完成', 'run.failed': '运行失败',
  'run.cancelled': '运行取消', 'run.paused': '运行暂停', 'run.resuming': '继续运行',
  'approval.requested': '发起审批', 'approval.decided': '审批处理', 'approval.expired': '审批超时',
  'iteration.started': '开始本轮迭代', 'iteration.completed': '本轮迭代完成', 'effect.unknown': '结果待核查',
  'execution.step_started': '步骤开始', 'execution.step_completed': '步骤完成', 'execution.step_failed': '步骤失败',
};
const colors: Record<string, string> = { succeeded: 'success', failed: 'error', running: 'processing', waiting_approval: 'warning', outcome_unknown: 'warning' };
const closed = new Set(['succeeded', 'failed', 'interrupted', 'cancelled', 'outcome_unknown']);
const attentionLimit = 3;
const pageSize = 10;

function NodeLabel({ group }: { group: RunNodeGroup }) {
  return <span className={styles.nodeLabel}>
    <strong>{group.name}</strong>
    <Tag color={colors[group.status]}>{nodeStatusLabels[group.status]}</Tag>
    {group.count > 1 && <small>{group.count} 个执行项</small>}
  </span>;
}

function EventPayload({ runId, summary }: { runId: string; summary: StudioEvent }) {
  const [value, setValue] = useState<StudioEvent>();
  const [error, setError] = useState<FormattedError>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
    setValue(undefined);
    request<RunEventPage>(`/runs/${encodeURIComponent(runId)}/events?after=${Math.max(0, summary.sequence - 1)}&limit=1`, { signal: controller.signal })
      .then(page => {
        if (controller.signal.aborted) return;
        const event = page.items.find(item => item.sequence === summary.sequence);
        if (!event) throw Error('事件明细已不可用。');
        setValue(event);
      }).catch(cause => { if (!controller.signal.aborted) setError(formatError(cause)); });
    return () => controller.abort();
  }, [runId, summary.sequence, attempt]);
  if (error) return <><ErrorBanner error={error}/><Button size="small" onClick={() => setAttempt(value => value + 1)}>重试读取</Button></>;
  if (!value) return <p role="status">正在读取事件明细…</p>;
  return Object.keys(value.data || {}).length ? <JsonView value={cleanValue(value.data)}/> : <p className="subtle">此事件没有附加数据。</p>;
}

function EventLog({ runId }: { runId: string }) {
  const [cursors, setCursors] = useState([0]);
  const [page, setPage] = useState<RunEventPage>();
  const [error, setError] = useState<FormattedError>();
  const [attempt, setAttempt] = useState(0);
  const cursor = cursors.at(-1)!;
  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
    setPage(undefined);
    request<RunEventPage>(`/runs/${encodeURIComponent(runId)}/events?after=${cursor}&limit=25`, { signal: controller.signal })
      .then(next => { if (!controller.signal.aborted) setPage(next); })
      .catch(cause => { if (!controller.signal.aborted) setError(formatError(cause)); });
    return () => controller.abort();
  }, [runId, cursor, attempt]);
  return <>
    <ErrorBanner error={error}/>
    {!page && !error && <p role="status">正在读取事件…</p>}
    {page && (page.items.length ? <Collapse key={cursor} size="small" destroyOnHidden items={page.items.map(event => ({
      key: event.sequence,
      label: <span className={styles.eventLabel}><small>#{event.sequence}</small>
        <strong>{eventLabels[event.type] || event.type}</strong>
        <span>{event.node_id || '运行'} · {time(event.created_at)}</span></span>,
      children: Object.keys(event.data || {}).length ? <JsonView value={cleanValue(event.data)}/> : <p className="subtle">此事件没有附加数据。</p>,
    }))}/> : <p className="subtle">没有更多事件。</p>)}
    <div className={styles.pager}>
      <Button size="small" disabled={cursors.length < 2} onClick={() => { setPage(undefined); setCursors(value => value.slice(0, -1)); }}>上一页</Button>
      <span>第 {cursors.length} 页</span>
      <Button size="small" disabled={!page?.has_more || (page.last_sequence ?? 0) <= cursor} onClick={() => {
        if (page?.last_sequence === undefined) return;
        setCursors(value => [...value, page.last_sequence!]);
        setPage(undefined);
      }}>下一页</Button>
      <Button size="small" type="link" onClick={() => setAttempt(value => value + 1)}>{error ? '重试读取' : '刷新此页'}</Button>
    </div>
  </>;
}

export default function RunHistory({ run, events }: { run: Json; events: StudioEvent[] }) {
  const [page, setPage] = useState(1);
  const nodes = run.workflow_snapshot?.nodes;
  const terminal = run.capabilities?.is_terminal === true || closed.has(run.status);
  const { groups, attention, counts } = useMemo(
    () => runOverview(events, Array.isArray(nodes) ? nodes.filter((n:Json) => n?.id).map((node:any) => ({id:node.id,label:stepName(node,nodes).title})) : [], run.id, terminal), [events, nodes, run.id, terminal],
  );
  const currentPage = Math.min(page, Math.max(1, Math.ceil(groups.length / pageSize)));
  function row(group: RunNodeGroup) {
    const event = group.latest.event;
    return {
      key: group.id,
      label: <NodeLabel group={group}/>,
      children: <><p className="subtle">{eventLabels[event.type] || event.type} · {time(event.created_at)} · 事件 #{event.sequence}</p>
        <EventPayload key={event.sequence} runId={run.id} summary={event}/></>,
    };
  }

  return <section className="panel" aria-label="执行过程">
    <div className="panel-heading"><h2>执行过程</h2></div>
    {groups.length ? <Space wrap className={styles.counts}>{Object.entries(nodeStatusLabels).filter(([key]) => counts[key]).map(([key, label]) =>
      <Tag key={key} color={colors[key]}>{label} {counts[key]}</Tag>,
    )}</Space> : <p className="subtle">暂无节点记录。</p>}
    {!!attention.length && <div className={styles.attention}>
      <h3>需要关注</h3>
      <ul>{attention.slice(0, attentionLimit).map(group => <li key={group.id}>
        <NodeLabel group={group}/>
        {!!group.latest.event.data?.error && <p>{errorMessage(group.latest.event.data.error)}</p>}
      </li>)}</ul>
      {attention.length > attentionLimit && <small>还有 {attention.length - attentionLimit} 项，请展开步骤记录查看。</small>}
    </div>}
    <Collapse size="small" className={styles.tools} destroyOnHidden items={[
      { key: 'nodes', label: `步骤记录（${groups.length}）`, children: groups.length ? <>
        <Collapse size="small" destroyOnHidden items={groups.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(row)}/>
        {groups.length > pageSize && <Pagination className={styles.pager} size="small" current={currentPage}
          pageSize={pageSize} total={groups.length} showSizeChanger={false} onChange={setPage}/>}
      </> : <p className="subtle">暂无节点记录。</p> },
      { key: 'events', label: '全部操作记录', children: <EventLog runId={run.id}/> },
      { key: 'snapshot', label: '运行时的配置', children: <JsonView value={cleanValue(run)}/> },
    ]}/>
  </section>;
}
