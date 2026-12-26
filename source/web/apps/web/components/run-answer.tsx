'use client';
import {useEffect, useState, type ReactNode} from 'react';
import {Alert, Button, Space} from 'antd';
import {currentIdentityEpoch, list, request, type Json} from '@/lib/api';
import {formatError} from '@/lib/errors';
import {runHref, type RunAsset} from '@/lib/run-links';
import {ErrorBanner, Status} from './shared';
import RunReport from './run-report';
import dynamic from 'next/dynamic';
const DatasetResult = dynamic(() => import('./dataset-result'));

const following = new Set(['pending','queued','running','resuming','paused','waiting_approval']);

const processing = new Set(['pending','queued','running','resuming']);

function Waiting({message,canRead}:{message:string;canRead:boolean}){
  const [elapsed,show]=useState(0);
  useEffect(()=>{
    const start=Date.now();
    const timer=window.setInterval(()=>show(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>window.clearInterval(timer);
  },[]);
  return <div className="task-wait">
    <div><strong role="status">{message}</strong>
      <span aria-hidden="true">{elapsed<60?elapsed+' 秒':Math.floor(elapsed/60)+' 分 '+elapsed%60+' 秒'}</span>
    </div>
    <div className="task-wait-line" aria-hidden="true"/>
    <p>进度会自动更新。{elapsed>=20&&canRead?'如果耗时较长，可在运行记录里查看，无需重复发送。':'结果会显示在这里。'}</p>
  </div>;
}

export default function RunAnswer({run, update, scope, canRead, actions}: {
  actions?:ReactNode;
  run: Json; update:(value:Json)=>void; scope?:RunAsset; canRead:boolean;
}) {
  const [files, setFiles] = useState<Json[]>([]);
  const [data, setData] = useState<Json>();
  const [issue, setIssue] = useState('');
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
    running:'正在处理你的任务…', resuming:'正在继续上次的任务…',
    interrupted:'处理已中断，请先核对已完成的步骤。',
    paused: run.capabilities?.can_resume&&canRead?'已暂停。打开本次运行后，可以继续运行。':'这次任务已暂停，请联系负责人确认。', cancelled:'本次运行已取消。', failed:'这次任务没有完成。',
    pending: '已收到任务，正在准备。', queued:'任务正在排队，稍后会自动开始。',
  } as Record<string,string>;
  return <>
    <div className="panel-heading">
      <h2><span className="task-y" aria-hidden>Y</span>{run.source_asset?.name||'任务结果'}</h2><Space wrap>
      <Status value={status}/>
      {canRead && <Button size="small" href={runHref(scope,id)} target="_blank" rel="noopener noreferrer">查看本次运行</Button>}
    </Space></div>
    {limited ? <Alert type="info" message="当前账号只能查看运行状态。"/> : <>
      {(issue || pending) && <Alert showIcon type="warning"
        message={issue || '结果还没有确认，请先核对进度，避免重复提交。'}
        action={<Button size="small" onClick={()=>setRetry(n=>n+1)}>{status === 'succeeded' ? '重新读取' : '刷新进度'}</Button>}/>}
      {!pending && (run.error ? <ErrorBanner error={formatError(run.error)}/> : status === 'succeeded' ? <>
        <RunReport run={run} files={files} actions={actions}/>
        {data && data.id === dataset && <DatasetResult dataset={data} chartSpec={run.chart_spec}/> }
      </> : !issue && (processing.has(status)
         ? <Waiting message={message[status]} canRead={canRead}/>
         : <p className="subtle" role="status">{message[status] || '状态暂时无法确认，请先查看运行进度。'}</p>))}
    </>}
    {actions&&(limited||pending||run.error||status!=='succeeded')&&
      <div className="answer-next">{actions}</div>}
  </>;
}
