'use client';
import type { Json } from '@/lib/api';
import { stepName } from '@/lib/workflow/history-graph';
import type { WorkflowNode } from '@/lib/workflow/types';
import { remainingFields } from '@/lib/workflow/history-values';
import { PresentationResult } from './workflow-studio/presentation-result';
import RunValues from './run-values';
import styles from './run-canvas.module.css';

// Keep the built-in table paging and authenticated downloads. Text, including
// JSON returned as a message, is read with the same labels as the step panel.
export default function RunReport({run}: {run: Json}) {
  const views: Json[] = Array.isArray(run.presentations) ? run.presentations.filter(Boolean) : [];
  const nodes: WorkflowNode[] = Array.isArray(run.workflow_snapshot?.nodes) ? run.workflow_snapshot.nodes : [];
  const remaining = remainingFields(run.outputs, views);
  return <div className={styles.report}>
    {views.map((view,index) => {
      const node = nodes.find(n => n?.id === view.node_id);
      const name = node ? stepName(node,nodes).title : '结果 ' + (index + 1);
      const body = view.kind === 'json' ? view.json : view.text;
      return <section key={index}>
        <h3>{name}</h3>
        {body != null && <RunValues value={body}/>}
        {(view.table || view.files?.length > 0) && <PresentationResult items={[{...view,node_id:name,kind:'content',text:undefined}]}/>}
      </section>;
    })}
    {Object.keys(remaining).length > 0 && <section><RunValues value={remaining}/></section>}
  </div>;
}
