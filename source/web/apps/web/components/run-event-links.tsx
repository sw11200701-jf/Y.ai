'use client';

import {useEffect, useState} from 'react';
import {request, time, type Json} from '@/lib/api';
import {errorMessage} from '@/lib/errors';
import {runHref} from '@/lib/run-links';

function Delivery({id}: {id: string}) {
  const [value, setValue] = useState<Json>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await request('/workflows/events/deliveries/' + encodeURIComponent(id), {signal: controller.signal});
        if (controller.signal.aborted) return;
        setValue(next);
        if (next.status === 'scheduled') timer = setTimeout(refresh, 2000);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void refresh();
    return () => {controller.abort(); clearTimeout(timer);};
  }, [id]);
  return <li><code>{id}</code> · {error ? '发送状态无法读取' : !value ? '正在查看发送状态' :
    value.run_id ? <a href={runHref(undefined, value.run_id)}>打开触发后的运行</a> :
      value.status === 'failed' ? '后续流程未启动。' + errorMessage({code:value.error_code}) : '计划于 ' + time(value.scheduled_at)}</li>;
}

export default function RunEventLinks({run, events}: {run: Json; events: Json[]}) {
  const origin = run.workflow_event;
  const sent = [...new Set<string>(events.filter(item => item.type === 'node.completed' &&
    typeof item.data?.outputs?.occurrence_id === 'string' && typeof item.data?.outputs?.scheduled_at === 'string')
    .map(item => item.data.outputs.occurrence_id))];
  if (!origin && !sent.length) return null;
  return <section className="panel" aria-label="关联事件">
    <h2>关联事件</h2>
    {origin && <p>事件 <code>{origin.event_id}</code> · <a href={runHref(undefined, origin.source_run_id)}>打开事件来源运行</a></p>}
    {!!sent.length && <ul>{sent.map(id => <Delivery key={id} id={id}/>)}</ul>}
  </section>;
}
