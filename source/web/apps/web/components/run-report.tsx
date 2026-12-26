'use client';
import {useMemo, useState, type ReactNode} from 'react';
import type { Json } from '@/lib/api';
import { stepName } from '@/lib/workflow/history-graph';
import type { WorkflowNode } from '@/lib/workflow/types';
import { answerText, remainingFields } from '@/lib/workflow/history-values';
import { reportFiles } from '@/lib/report-files';
import AnswerTools from './answer-tools';
import { PresentationResult } from './workflow-studio/presentation-result';
import ResultContent from './result-content';
import {Artifacts,ErrorBanner} from './shared';
import styles from './run-canvas.module.css';

function ReportFiles({items,id}:{items:unknown[];id?:string}){
  const [error,setError]=useState('');
  return <>
    {error&&<ErrorBanner error={error}/>}
    <Artifacts items={items} runId={id} onError={setError}/>
  </>;
}

export default function RunReport({run,actions,files}: {run:Json;actions?:ReactNode;files?:unknown[]}) {
  const nodes: WorkflowNode[] = Array.isArray(run.workflow_snapshot?.nodes) ? run.workflow_snapshot.nodes : [];
  const {views,remaining,text,items} = useMemo(()=>{
    const all:Json[]=Array.isArray(run.presentations)?run.presentations.filter(Boolean):[];
    const {items,withoutIds}=reportFiles(run,files);
    const views=all.map(view=>{
      const body=view.kind==='json'?withoutIds(view.json):view.text;
      return {view,body};
    }).filter(({view,body})=>view.table || (body!=null && (typeof body!=='object'||
      Array.isArray(body)||Object.keys(body).length>0)));
    const more=remainingFields(withoutIds(run.outputs) as Json,all);
    const parts=views.map(({body})=>answerText(body));
    if(Object.keys(more).length)parts.push(answerText(more));
    return {views,items,remaining:more,text:parts.filter(Boolean).join('\n\n')};
  },[run.id,run.run_id,run.artifact_ids,run.outputs,run.presentations,files]);
  return <div className={styles.report+' reading-sheet'}>
    {views.map(({view,body},index) => {
      const node = nodes.find(n => n?.id === view.node_id);
      const name = node ? stepName(node,nodes).title : '结果 ' + (index + 1);
      return <section key={index}>
        {(views.length>1||node?.ui?.label)&&<h3>{name}</h3>}
        {body != null && <ResultContent value={body}/>}
        {view.table && <PresentationResult items={[{node_id:name,kind:'content',table:view.table}]}/>}
      </section>;
    })}
    {Object.keys(remaining).length > 0 && <section><ResultContent value={remaining}/></section>}
    {items.length>0&&<ReportFiles key={run.id??run.run_id} items={items} id={run.id??run.run_id}/>}
    {actions?<div className="answer-next">
      <AnswerTools text={text}/>{actions}
    </div>:<AnswerTools text={text}/>}
  </div>;
}
