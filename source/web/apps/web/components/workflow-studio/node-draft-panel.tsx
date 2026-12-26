'use client';
import {errorMessage} from '@/lib/errors';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { commitNodeDraft, nodeSettingsChange, type NodeSettingsChange } from '@/lib/workflow/node-draft';
import type { WorkflowDefinition } from '@/lib/workflow/types';
import { NodeSettings } from './node-settings';
import styles from './studio.module.css';

type Settings = ComponentProps<typeof NodeSettings>;
export function NodeDraftPanel({ onCommit, onCancel, onDirtyChange, saveScopeNote, heading, tools, ...props }: Omit<Settings, 'onChange' | 'onWorkflowChange' | 'onValidity'> & { onCommit: (value: WorkflowDefinition,change:NodeSettingsChange) => void | Promise<void>; onCancel: () => void; onDirtyChange?: (dirty: boolean) => void; heading?: React.ReactNode; tools?: React.ReactNode; saveScopeNote?:string }) {
  const issue=useRef<HTMLDivElement>(null);
  function locateIssue(){
    requestAnimationFrame(()=>{
      // The save bar stays visible while the settings beneath it scroll.
      issue.current?.scrollIntoView({block:'center'});
      issue.current?.focus({preventScroll:true});
    });
  }
  const [baseline] = useState(() => JSON.parse(JSON.stringify(props.workflow)) as WorkflowDefinition);
  const validRef=useRef(true),issuesRef=useRef<string[]>([]),errorKind=useRef<'validation'|'commit'|null>(null);const [validationIssues,setValidationIssues]=useState<string[]>([]);const [saved,setSaved]=useState(false);const [saving,setSaving]=useState(false); const pending=useRef(false); const [draft, setDraft] = useState(baseline); const [valid, setValid] = useState(true); const [edited, setEdited] = useState(false); const [error, setError] = useState('');
  const latest = useRef(props.workflow); latest.current = props.workflow;
  const mounted = useRef(true); useEffect(() => {mounted.current=true;return()=>{mounted.current=false;};},[]);
  const node = draft.nodes.find(node => node.id === props.node.id)!;
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const unsaved = dirty || edited && !valid;
  const notify = useRef(onDirtyChange); notify.current = onDirtyChange;
  useEffect(() => { notify.current?.(unsaved); }, [unsaved]); useEffect(() => () => notify.current?.(false), []);
  return <section onChangeCapture={() => setEdited(true)}><div className={styles.nodeSaveBar}><button disabled={saving} onClick={async () => { if(pending.current)return;if(!validRef.current){errorKind.current='validation';setError(issuesRef.current[0]||'请补全下方标记的内容。');locateIssue();return;}pending.current=true;setSaving(true);errorKind.current=null;setError('');try { const next = commitNodeDraft(latest.current, baseline, draft, node.id); await onCommit(next,nodeSettingsChange(baseline,draft,node.id)); if(mounted.current){setSaved(true);onCancel();} } catch (error) { errorKind.current='commit';if(mounted.current){setError(errorMessage(error));locateIssue();} } finally {pending.current=false;if(mounted.current)setSaving(false);} }}>{saving?'保存中…':saved?'已保存':'保存节点'}</button><button disabled={saving} onClick={onCancel}>取消</button>{unsaved&&<span role="status" className={styles.hint}>未保存</span>}{heading}</div>
      {error&&<div role="alert" tabIndex={-1} ref={issue} className={styles.errorText}>
        <strong>节点尚未保存</strong>　{errorKind.current==='validation'?validationIssues[0]||error:error}
      </div>}
      {tools}<label className={styles.field}><span>节点名称</span><input placeholder="用一句话概括这一步，例如核对报销金额" disabled={saving} aria-label="节点草稿名称" value={node.ui?.label || ''} onChange={event => setDraft(value => ({ ...value, nodes: value.nodes.map(item => item.id === node.id ? { ...item, ui: { ...item.ui, label: event.target.value } } : item) }))} /></label>
    <fieldset className={styles.nodeDraftFields} disabled={saving}><NodeSettings {...props} onIssues={items=>{issuesRef.current=items;setValidationIssues(items);}} node={node} workflow={draft} onChange={patch => setDraft(value => ({ ...value, nodes: value.nodes.map(item => item.id === node.id ? { ...item, ...patch } : item) }))} onWorkflowChange={setDraft} onValidity={value=>{validRef.current=value;setValid(value);if(value&&errorKind.current==='validation'){errorKind.current=null;setError('');}}} /></fieldset>
  {saveScopeNote&&<details className={styles.details}><summary>保存说明</summary><p>{saveScopeNote}</p></details>}</section>;
}
