'use client';
import {useEffect, useState} from 'react';
import {Alert, Button, Space} from 'antd';
import {currentIdentityEpoch, list, request, type Json} from '@/lib/api';
import {formatError, type FormattedError} from '@/lib/errors';
import {runHref, type RunAsset} from '@/lib/run-links';
import {Artifacts, ErrorBanner, Status} from './shared';
import RunReport from './run-report';
import RunValues from './run-values';

const following = new Set(['pending','queued','running','resuming','paused','waiting_approval']);

export default function RunAnswer({run, update, scope, canRead}: {
  run: Json; update:(value:Json)=>void; scope?:RunAsset; canRead:boolean;
}) {
  const [files, setFiles] = useState<Json[]>([]);
  const [data, setData] = useState<Json>();
  const [issue, setIssue] = useState('');
  const [download, setDownload] = useState<FormattedError|string>();
  const [retry, setRetry] = useState(0);
  const {id, status, metadata_only: limited, dataset_id: dataset} = run;
  const path = '/runs/' + encodeURIComponent(id);
  useEffect(() => {
    const controller = new AbortController(), epoch = currentIdentityEpoch();
    const stopped = () => controller.signal.aborted || currentIdentityEpoch() !== epoch;
    let timer: number | undefined;
    const options = () => ({signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])});
    setIssue('');
    if (limited) { setFiles([]); setData(undefined); return; }
    if (status === 'succeeded') {
      // Keep the primary answer visible if just one of the optional reads fails.
      const missing = new Set<string>();
      const unavailable = (part:string) => {
        missing.add(part);
        if (!stopped()) setIssue('回答已生成，暂时无法读取' + [...missing].join('和') + '。');
      };
      void list(path + '/artifacts', options()).then(value => {
        if (!stopped()) setFiles(value);
      }).catch(() => unavailable('文件'));
      if (dataset) void request('/datasets/' + encodeURIComponent(dataset), options()).then(value => {
        if (!stopped()) setData(value);
      }).catch(() => unavailable('结果数据'));
    } else if (following.has(status) || (retry && status === 'outcome_unknown')) {
      const interval = status === 'waiting_approval' || status === 'paused' ? 5000 : 1500;
      const check = async () => {
        if (stopped()) return;
        if (document.visibilityState === 'hidden') { timer = window.setTimeout(check, interval); return; }
        try {
          const item = await request(path, options());
          if (stopped()) return;
          if (item.id !== id) { setIssue('未能核对这次运行，请返回运行记录确认。'); return; }
          update(item);
          if (!item.metadata_only && status === item.status && following.has(status)) timer = window.setTimeout(check, interval);
        } catch (cause) {
          if (!stopped()) setIssue([401,403,404].includes((cause as Json)?.status)
            ? formatError(cause).message : '暂时读不到处理进度，请刷新进度，无需重新发送。');
        }
      };
      timer = window.setTimeout(check, retry ? 0 : interval);
    }
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [id, status, path, limited, dataset, update, retry]);

  const pending = status === 'outcome_unknown';
  const message = {
    waiting_approval: run.capabilities?.can_resume && canRead ? '审批已通过。打开本次运行，点击“继续运行”。' : '已交给审批人，审批后可继续。',
    paused: '运行已暂停。', cancelled:'本次运行已取消。', failed:'这次任务没有完成。',
    pending: '已收到任务，正在准备。', queued:'任务正在排队，稍后会自动开始。',
  } as Record<string,string>;
  return <>
    <div className="panel-heading"><h2>回答</h2><Space wrap>
      <Status value={status}/>
      {canRead && <Button size="small" href={runHref(scope,id)} target="_blank" rel="noopener noreferrer">查看本次运行</Button>}
    </Space></div>
    {limited ? <Alert type="info" message="当前账号只能查看运行状态。"/> : <>
      {(issue || pending) && <Alert showIcon type="warning"
        message={issue || '结果还没有确认，请先核对进度，避免重复提交。'}
        action={<Button size="small" onClick={()=>setRetry(n=>n+1)}>{status === 'succeeded' ? '重新读取' : '刷新进度'}</Button>}/>}
      {!pending && (run.error ? <ErrorBanner error={formatError(run.error)}/> : status === 'succeeded' ? <>
        <RunReport run={run}/>
        {data && <details><summary>结果数据</summary><RunValues value={data}/></details>}
        {download && <ErrorBanner error={download}/>}
        {files.length > 0 && <Artifacts items={files} runId={id} onError={setDownload}/>}
      </> : !issue && <p className="subtle">{message[status] || '任务已提交，正在处理…'}</p>)}
    </>}
  </>;
}
