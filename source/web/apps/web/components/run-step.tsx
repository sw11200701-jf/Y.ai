'use client';
import { Button, Select } from 'antd';
import { LeftOutlined, RightOutlined, CloseOutlined } from '@ant-design/icons';
import type { Json } from '@/lib/api';
import { formatError } from '@/lib/errors';
import { publicReasoningDisplay } from '@/lib/workflow/public-reasoning';
import { elapsed, stepState, type HistoryStep } from '@/lib/workflow/history-graph';
import { entryReceipt, present, sameContent } from '@/lib/workflow/history-values';
import { portLabel } from './workflow-studio/studio-node';
import RunValues from './run-values';
import { SupportReference } from './shared';
import styles from './run-canvas.module.css';

export function branchName(step: HistoryStep, port: string) {
  if (step.node.type === 'if_else') {
    if (port === 'true') return '条件成立';
    if (port === 'false') return '条件不成立';
  }
  if (port === 'else') return '其他情况';
  const name = portLabel(step.node, port);
  return typeof name === 'string' ? name : '其他路线';
}
function explanation(step: HistoryStep) {
  const port = step.trace?.technical?.selected_port;
  if (step.state === 'skipped') return '流程走了其他路线，跳过这一步是正常的。';
  if (step.state === 'not_tested') return '这次只测试指定步骤，其他步骤没有参与。';
  if (step.state === 'waiting') return '还没轮到这一步。';
  if (step.state === 'unrecorded') return '暂时没有这一步的执行记录。';
  if (typeof port === 'string' && port && port !== 'default') return '本次选择了“' + branchName(step, port) + '”这条路线。';
  if (step.rounds.length) return '记录中有 ' + step.rounds.length + ' 轮处理，选择一轮可查看里面的步骤。';
  return '';
}

export default function RunStep({step, run, steps, select, enter, close, loading, unavailable, nextSteps}: {
  step: HistoryStep; run: Json; steps: HistoryStep[]; nextSteps: HistoryStep[]; select: (id: string) => void;
  enter: (index: number) => void; close: () => void; loading: boolean; unavailable: boolean;
}) {
  const {trace, node, title, state, purpose, error} = step;
  const status = stepState(state);
  const index = steps.indexOf(step);
  const reason = trace?.reasoning && publicReasoningDisplay(trace.reasoning);
  const usesModel = ['llm','agent','question_classifier','parameter_extractor'].includes(node.type);
  const entry = node.type === 'start' || node.type === 'input' || node.type.startsWith('trigger_');
  const message = run.request?.message;
  const input = !present(trace?.inputs) && entry && !step.key.includes('].') && trace
    ? {prompt:message?.text || run.request?.prompt, inputs: run.request?.inputs, attachments: message?.attachment_ids?.length ? message.attachment_ids.length + ' 份' : null}
    : trace?.inputs;
  const terminal = node.type === 'output' || node.type === 'answer';
  const passed = terminal && present(input) && sameContent(input, (trace?.outputs as Json)?.values || trace?.outputs);
  const completedEntry = entry && (state === 'succeeded' || state === 'completed');
  const received = completedEntry ? entryReceipt(input, trace?.outputs) : '';
  const forwarded=completedEntry&&present(input)&&present(trace?.outputs)&&
    (sameContent(input,trace?.outputs)||(Object.keys(trace?.outputs as Json).length===1&&present((input as Json).inputs)&&sameContent((input as Json).inputs,(trace?.outputs as Json).inputs)));
  const condition = node.type === 'if_else' && (trace?.inputs as Json)?.conditions;
  const fieldRef = node.inputs?.conditions?.[0]?.left?.['$ref'];
  const prop = typeof fieldRef === 'string' && fieldRef.startsWith('inputs.') ? fieldRef.substring(7) : '';
  const label = run.workflow_snapshot?.input_schema?.properties?.[prop]?.title;
  const fact = condition?.length===1 && typeof label==='string' && label && ['string','number'].includes(typeof condition[0]?.left)
    ? label + '为“' + condition[0].left + '”。' : '';
  const note = explanation(step);
  const failure = error && formatError(error);
  return <aside className={styles.inspector} aria-label="步骤详情">
    <div className={styles.stepBar}>
      <strong>步骤详情</strong>
      <div>
        <Button type="text" size="small" icon={<LeftOutlined/>} aria-label="上一步" title="上一步"
          disabled={index <= 0} onClick={() => select(steps[index-1].node.id)}/>
        <span>{index+1} / {steps.length}</span>
        <Button type="text" size="small" icon={<RightOutlined/>} aria-label="下一步" title="下一步"
          disabled={index+1 >= steps.length} onClick={() => select(steps[index+1].node.id)}/>
        <Button type="text" size="small" icon={<CloseOutlined/>} aria-label="收起步骤详情" title="收起步骤详情" onClick={close}/>
      </div>
    </div>
    <div key={step.key} className={styles.stepBody} tabIndex={0}>
      <div className={styles.stepHeading}><h2>{title}</h2><span data-state={state}>{status}</span></div>
      <p className={styles.muted}>{purpose}{elapsed(trace) && ' 用时' + elapsed(trace) + '。'}</p>
      {failure?.message && state !== 'outcome_unknown' && failure.message !== (run.error && formatError(run.error).message) && <div className={styles.failure} role="alert"><strong>遇到了什么问题</strong>
        <p>{failure.message}</p><SupportReference value={failure.request_id}/></div>}
      {note && <div className={styles.note}>{fact}<span>{note}</span>
        {!!nextSteps.length && <div>接下来
          {nextSteps.map(s => <button key={s.key} type="button" className={styles.link} onClick={() => select(s.node.id)}>{s.title} →</button>)}
        </div>}
      </div>}
      {step.rounds.length > 0 && <Select aria-label="查看某一轮的步骤" style={{width:'100%'}} placeholder="查看某一轮的步骤"
        value={undefined} onChange={enter} options={step.rounds.map(i=>({value:i,label:'查看第 '+(i+1)+' 轮'}))}/>}
      {state !== 'skipped' && state !== 'not_tested' && <>
        {!trace && loading ? <p role="status">正在读取这一步的内容…</p> :
          !trace && unavailable ? <p>暂时读不到这一步的内容，请用画布上方的按钮重新读取。</p> :
          trace ? <>
            {passed ? <details className={styles.raw}><summary>收到的内容与下方结果相同，展开查看</summary><RunValues value={input}/></details>
              : fact ? <details className={styles.raw}><summary>查看判断条件</summary><RunValues value={input}/></details>
              : <section><h3>收到的内容</h3>
                <RunValues value={input} schema={entry ? run.workflow_snapshot?.input_schema : undefined} empty="没有单独记录输入。"/></section>}
            {reason?.text ? <section><h3>思考摘要</h3><p className={styles.text}>{reason.text}</p>
              {reason.status === 'truncated' && <small>摘要只保留了部分内容。</small>}</section>
              : usesModel && <section><h3>思考摘要</h3><p className={styles.muted}>{state === 'running'
                ? '处理还在进行中。' : '这次没有可公开展示的思考摘要。'}</p></section>}
            {received || forwarded ? <section><h3>处理结果</h3><p>{received || '已将收到的内容交给下一步。'}</p>
              <details className={styles.raw}><summary>查看传递的完整内容</summary><RunValues value={trace.outputs}/></details>
            </section>:!(node.type === 'if_else' && note && typeof (trace.outputs as Json)?.result === 'boolean' && Object.keys(trace.outputs as Json).length===1) && <section><h3>处理结果</h3><RunValues value={trace.outputs}
              empty={state === 'running' ? '正在处理，请稍候。' : state === 'waiting_approval' ? '审核完成后才能继续。' : '这一步没有单独记录结果。'}/></section>}
            {present(trace.sources) && <section><h3>参考资料</h3><RunValues value={trace.sources}/></section>}
          </> : null}
      </>}
      <details className={styles.raw}><summary>查看步骤编号与时间</summary>
        <p>步骤编号　{step.key}</p>
        {trace?.started_at && <p>开始　{new Date(trace.started_at).toLocaleString('zh-CN')}</p>}
        {trace?.completed_at && <p>结束　{new Date(trace.completed_at).toLocaleString('zh-CN')}</p>}
      </details>
    </div>
  </aside>;
}
