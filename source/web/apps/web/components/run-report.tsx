'use client';
import type { Json } from '@/lib/api';
import { stepName } from '@/lib/workflow/history-graph';
import type { WorkflowNode } from '@/lib/workflow/types';
import {useMemo} from 'react';
import AnswerTools from './answer-tools';
import { answerText, remainingFields } from '@/lib/workflow/history-values';
import { PresentationResult } from './workflow-studio/presentation-result';
import ResultContent from './result-content';
import styles from './run-canvas.module.css';

// Keep the built-in table paging and authenticated downloads. Text, including
// JSON returned as a message, is read with the same labels as the step panel.
export default function RunReport({run}: {run: Json}) {
  const views: Json[] = Array.isArray(run.presentations) ? run.presentations.filter(Boolean) : [];
  const nodes: WorkflowNode[] = Array.isArray(run.workflow_snapshot?.nodes) ? run.workflow_snapshot.nodes : [];
  const {remaining,text} = useMemo(()=>{
    const more = remainingFields(run.outputs, views);
    const parts=views.map(view=>answerText(view.kind==='json'?view.json:view.text));
    if(Object.keys(more).length)parts.push(answerText(more));
    return {remaining:more,text:parts.filter(Boolean).join('\n\n')};
  },[run.outputs,run.presentations]);
  return <div className={styles.report+' reading-sheet'}>
    {views.map((view,index) => {
      const node = nodes.find(n => n?.id === view.node_id);
      const name = node ? stepName(node,nodes).title : '结果 ' + (index + 1);
      const body = view.kind === 'json' ? view.json : view.text;
      return <section key={index}>
        {(views.length>1||node?.ui?.label)&&<h3>{name}</h3>}
        {body != null && <ResultContent value={body}/>}
        {(view.table || view.files?.length > 0) && <PresentationResult items={[{...view,node_id:name,kind:'content',text:undefined}]}/>}
      </section>;
    })}
    {Object.keys(remaining).length > 0 && <section><ResultContent value={remaining}/></section>}
    {text&&<AnswerTools text={text}/>}
  </div>;
}
