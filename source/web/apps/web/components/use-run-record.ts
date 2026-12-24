'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentIdentityEpoch, list, request, send, type Json } from '@/lib/api';
import { formatError, type FormattedError } from '@/lib/errors';
import { runInScope, type RunAsset } from '@/lib/run-links';
import { readOverview, type EventOverview } from '@/lib/workflow/history-read';

type Section = '步骤' | '文件' | '数据表';
type Action = 'resume' | 'cancel';
const active = new Set(['queued','running','pending','resuming','waiting_approval','paused']);
const invalid = '运行链接不完整，请返回列表，重新选择一条记录。';
const stable = (id: string) => /^[A-Za-z0-9_-]{1,160}$/.test(id);

// The run is authoritative. Optional panels may fail independently. A change
// of viewer, policy or route invalidates every outstanding read, including polls.
export function useRunRecord(id: string, scope: RunAsset | undefined, compact: boolean) {
  const [run, setRun] = useState<Json>();
  const [overview, setOverview] = useState<EventOverview>();
  const [files, setFiles] = useState<Json[]>([]);
  const [dataset, setDataset] = useState<Json>();
  const [error, setError] = useState<FormattedError>();
  const [missing, setMissing] = useState<Section[]>([]);
  const [busy, setBusy] = useState(true);
  const [action, setAction] = useState<Action>();
  const [refresh, setRefresh] = useState(0);
  const previous = useRef<EventOverview | undefined>(undefined);
  const operation = useRef(false);
  const mounted = useRef(false);
  const reader = useRef<AbortController | undefined>(undefined);
  const kind = scope?.kind, assetId = scope?.id;
  const clear = useCallback(() => {
    previous.current = undefined;
    setRun(undefined); setOverview(undefined); setFiles([]); setDataset(undefined); setMissing([]);
  }, []);
  const read = useCallback(async (quiet = false) => {
    if (!stable(id)) { setError({message:invalid}); setBusy(false); return; }
    reader.current?.abort();
    const controller = new AbortController();
    reader.current = controller;
    const {signal} = controller;
    const epoch = currentIdentityEpoch();
    const current = () => mounted.current && !signal.aborted && epoch === currentIdentityEpoch();
    const path = '/runs/' + encodeURIComponent(id);
    if (!quiet) {setBusy(true); setError(undefined); setMissing([]);}
    try {
      const item = await request(path, {signal});
      if (!current()) return;
      if (item.id !== id) throw Error(invalid);
      if (kind && assetId && !runInScope(item, {kind, id:assetId})) throw Error('这条记录不属于所选项目，请返回项目列表重新选择。');
      if (item.metadata_only) { clear(); setRun(item); return; }
      setRun(item);
      if (!quiet) setRefresh(n => n+1);
      const tasks: Promise<unknown>[] = [];
      const issues = new Set<Section>();
      function optional<T>(part: Section, promise: Promise<T>, show: (value:T) => void, reset: () => void) {
        tasks.push(promise.then(value => {if (current()) show(value);}).catch(() => {
          if (current()) { reset(); issues.add(part); }
        }));
      }
      optional('步骤', readOverview(request, id, signal, quiet ? previous.current : undefined, compact),
        page => {previous.current = page;setOverview(page);}, () => {previous.current = undefined;setOverview(undefined);});
      if (!quiet || !active.has(item.status) || item.artifact_ids?.length || item.document_artifact_ids?.length) {
        optional('文件', list(path + '/artifacts',{signal}), setFiles, () => setFiles([]));
      }
      if (item.dataset_id) {
        optional('数据表',request('/datasets/'+encodeURIComponent(item.dataset_id),{signal}),setDataset,()=>setDataset(undefined));
      } else setDataset(undefined);
      await Promise.all(tasks);
      if (current()) setMissing([...issues]);
    } catch (cause) {
      if (!current()) return;
      clear();
      setError(formatError(cause));
    } finally {
      if (current()) { reader.current = undefined; setBusy(false); }
    }
  },[id,kind,assetId,compact,clear]);
  useEffect(() => {
    mounted.current = true;
    void read();
    const reset = () => {reader.current?.abort();clear();setBusy(false);setError({message:'访问权限已变化，请刷新记录。'});};
    const leave = (event:Event) => {if (operation.current) event.preventDefault();};
    const changes = ['zhangpu:permissions-changed','zhangpu:data-policy-changed','zhangpu:session-expired'];
    changes.forEach(name => window.addEventListener(name,reset));
    window.addEventListener('zhangpu:before-navigation',leave);
    return () => {
      mounted.current = false;
      reader.current?.abort();
      changes.forEach(name => window.removeEventListener(name,reset));
      window.removeEventListener('zhangpu:before-navigation',leave);
    };
  },[read,clear]);
  useEffect(() => {
    if (!run || run.metadata_only || !active.has(run.status)) return;
    const timer = setInterval(() => {
      if (!operation.current && !reader.current && document.visibilityState !== 'hidden') void read(true);
    }, run.status === 'waiting_approval' || run.status === 'paused' ? 5000 : 1800);
    return () => clearInterval(timer);
  }, [run?.id,run?.status,run?.metadata_only,read]);

  async function act(next: Action) {
    if (!run || operation.current || run.metadata_only || run.capabilities?.[next==='resume'?'can_resume':'can_cancel'] !== true) return;
    const epoch = currentIdentityEpoch();
    operation.current = true;
    reader.current?.abort();
    setAction(next); setError(undefined);
    const current = () => mounted.current && epoch === currentIdentityEpoch();
    try {
      const value = await send('/runs/' + encodeURIComponent(id) + '/' + next);
      if (value.id !== id) throw Error(invalid);
      if (current()) await read();
    } catch (cause) {
      if (!current()) return;
      const problem = formatError(cause);
      clear();
      setError(cause instanceof TypeError || (cause as any)?.name === 'TimeoutError'
        ? {message:'没有收到操作结果，请先刷新这条记录核对状态，避免重复操作。'} : problem);
    } finally {
      operation.current = false;
      if (current()) {setAction(undefined);setBusy(false);}
    }
  }
  return {run,events:overview?.items || [],files,dataset,error,setError,busy,missing,read,refresh,action,act};
}
