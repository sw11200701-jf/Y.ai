'use client';
import {useEffect,useRef,useState} from 'react';
import {Alert,Button,Input,Modal,Space,Spin} from 'antd';
import {currentIdentityEpoch} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {bindingFingerprint,bindingProblems,canCreateFilePreview,type FileBindings,type FileDiagnostic,type WorkflowFilePreview} from '@/lib/workflow-file-view';
import type {WorkflowDefinition} from '@/lib/workflow/types';
import {ErrorBanner} from './shared';
import {WorkflowFileBindings,WorkflowFileReport,WorkflowFileSummary} from './workflow-file-panels';
import styles from './workflow-file-io.module.css';

type Props={open:boolean;maxBytes?:number;onClose:()=>void;onPreview:(file:File,signal:AbortSignal,archiveEntry?:string)=>Promise<WorkflowFilePreview>;onCheck:(preview:WorkflowFilePreview,bindings:FileBindings,signal:AbortSignal)=>Promise<WorkflowFilePreview>;beforeCreate:()=>boolean|Promise<boolean>;onCreate:(preview:WorkflowFilePreview,bindings:FileBindings,name:string,idempotencyKey:string,saveMigration?:boolean)=>Promise<WorkflowDefinition>;onCreated:(workflow:WorkflowDefinition)=>void|Promise<void>};
/** No transport guesses: the frozen backend adapter supplies all inspection/confirmation calls. */
export default function WorkflowFileImport(props:Props){
 const [file,setFile]=useState<File>(),[preview,setPreview]=useState<WorkflowFilePreview>(),[bindings,setBindings]=useState<FileBindings>({}),[checked,setChecked]=useState(''),[name,setName]=useState(''),[busy,setBusy]=useState(''),[dragging,setDragging]=useState(false),[error,setError]=useState<string|FormattedError>('');
 const [member,setMember]=useState('');
 const needsMember=!!preview?.archiveEntries?.length&&!preview.archiveEntry;
 const [serverReport,setServerReport]=useState<FileDiagnostic[]>([]);
 const generation=useRef(0),active=useRef(true),pending=useRef(''),controller=useRef(new AbortController()),confirmationKey=useRef(''),migrationKey=useRef('');
 function invalidate(){setMember('');generation.current++;controller.current.abort();controller.current=new AbortController();setPreview(undefined);setBindings({});setChecked('');setName('');confirmationKey.current='';migrationKey.current='';setError('');setServerReport([]);}
 useEffect(()=>{active.current=true;if(props.open){invalidate();setFile(undefined);pending.current='';setBusy('');}return()=>{active.current=false;generation.current++;controller.current.abort();};},[props.open]);
 useEffect(()=>{const clear=()=>{invalidate();setFile(undefined);pending.current='';setBusy('');props.onClose();};window.addEventListener('zhangpu:session-expired',clear);window.addEventListener('zhangpu:access-denied',clear);window.addEventListener('zhangpu:data-policy-changed',clear);return()=>{window.removeEventListener('zhangpu:session-expired',clear);window.removeEventListener('zhangpu:access-denied',clear);window.removeEventListener('zhangpu:data-policy-changed',clear);};},[props.onClose]);
 function choose(value?:File){if(pending.current==='create')return;invalidate();pending.current='';setBusy('');setFile(value);if(value&&props.maxBytes&&value.size>props.maxBytes)setError(`文件超过当前服务允许的${props.maxBytes}字节，请缩小文件后重试。`);}
 async function action(kind:string,run:(current:()=>boolean)=>Promise<void>){if(pending.current)return;const epoch=currentIdentityEpoch(),ticket=generation.current,current=()=>active.current&&epoch===currentIdentityEpoch()&&ticket===generation.current;pending.current=kind;setBusy(kind);setError('');setServerReport([]);try{await run(current);}catch(error){if(current()){setError(formatError(error));const report=(error as {fileDiagnostics?:FileDiagnostic[]}).fileDiagnostics;if(Array.isArray(report))setServerReport(report);}}finally{if(current()){pending.current='';setBusy('');}}}
 async function inspect(archiveEntry?:string){if(!file||props.maxBytes&&file.size>props.maxBytes)return;await action('preview',async current=>{const result=await props.onPreview(file,controller.current.signal,archiveEntry);if(!current())return;setPreview(result);setName(result.name);setBindings({});setChecked(bindingFingerprint({}));confirmationKey.current='';});}
 async function check(){if(!preview)return;const problems=bindingProblems(preview.bindings,bindings);if(problems.length){setError(problems.join(' '));return;}await action('check',async current=>{const result=await props.onCheck(preview,bindings,controller.current.signal);if(!current())return;setPreview(result);setChecked(bindingFingerprint(bindings));});}
 const canConfirm=!!preview&&checked===bindingFingerprint(bindings)&&canCreateFilePreview(preview,bindings);
 async function create(saveMigration=false){
  if(!preview||!name.trim()||(saveMigration?!preview.canSaveMigration:!canConfirm))return;
  await action('create',async current=>{
   if(await props.beforeCreate()!==true||!current())return;
   const key=saveMigration?migrationKey:confirmationKey;
   if(!key.current)key.current=crypto.randomUUID();
   const workflow=await props.onCreate(preview,saveMigration?{}:bindings,name.trim(),key.current,saveMigration);
   if(!current())return;
   await props.onCreated(workflow);
   if(current())props.onClose();
  });
 }
 function close(){if(pending.current==='create')return;invalidate();setFile(undefined);pending.current='';setBusy('');props.onClose();}
 return <Modal open={props.open} title="导入工作流文件" centered className={styles.dialog} width="min(1040px,calc(100vw - 24px))" onCancel={close} footer={<div className={styles.footer}>
  <Button disabled={busy==='create'} onClick={close}>取消</Button>
  {!preview?<Button type="primary" loading={busy==='preview'} disabled={!file||!!busy||!!props.maxBytes&&file.size>props.maxBytes} onClick={()=>void inspect()}>检测与预览</Button>:needsMember?<>
   <Button disabled={!!busy} onClick={()=>choose(file)}>重新选择文件</Button><Button type="primary" disabled={!member||!!busy} loading={busy==='preview'} onClick={()=>void inspect(member)}>检测所选工作流</Button>
  </>:<>
   <Button disabled={!!busy} onClick={()=>choose(file)}>重新选择或检测</Button>
   {!!preview.bindings.length&&<Button disabled={!!busy} loading={busy==='check'} onClick={()=>void check()}>重新检查资源映射</Button>}
   {preview.canSaveMigration&&<Button type={canConfirm?'default':'primary'} loading={busy==='create'&&!canConfirm} disabled={!!busy||!name.trim()} onClick={()=>void create(true)}>保存为迁移草稿</Button>}
   {(!preview.canSaveMigration||preview.canCreate)&&<Button type="primary" loading={busy==='create'&&canConfirm} disabled={!!busy||!name.trim()||!canConfirm} onClick={()=>void create()}>确认新建工作流草稿</Button>}
  </>}
 </div>}>
  <Alert type="info" showIcon message="默认新建，不覆盖当前流程" description="选择和预览不运行节点、不调用模型或外部URL。未知语义与缺失资源会保留在检查报告中；确认时再次检查当前权限。"/><ErrorBanner error={error}/>
  {!preview&&<label className={styles.picker} data-dragging={dragging} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);if(event.dataTransfer.files.length!==1){setError('请每次选择一个工作流文件。');return;}choose(event.dataTransfer.files[0]);}}>选择或拖入工作流文件<input type="file" accept=".json,.yaml,.yml,.dsl,.zip" aria-label="选择工作流导入文件" disabled={busy==='create'} onChange={event=>choose(event.target.files?.[0])}/><small>支持的业务结构与Dify版本以服务端检测报告为准；扩展名相同不代表语义兼容。</small>{file&&<strong>{file.name} · {file.size}字节</strong>}</label>}
  {busy&&busy!=='create'&&<div className={styles.status} role="status"><Spin size="small"/> 正在进行服务端检查，可取消；尚未创建流程。</div>}
  {needsMember&&<label className={styles.name}>ZIP 中的工作流<select aria-label="ZIP 中的工作流" value={member} onChange={event=>setMember(event.target.value)}><option value="">请选择一份</option>{preview?.archiveEntries?.map(path=><option key={path} value={path}>{path}</option>)}</select></label>}
  {preview&&!needsMember&&<>{preview.canSaveMigration&&<Alert type="warning" showIcon message="可导入为迁移草稿" description="原节点和连线会保留在画布。标为待适配的节点和待绑定的资源可在草稿中处理，完成前不能运行或发布。"/>}<WorkflowFileSummary preview={preview}/><WorkflowFileReport items={preview.diagnostics}/><WorkflowFileReport items={serverReport}/><WorkflowFileBindings requirements={preview.bindings} value={bindings} disabled={!!busy} onChange={value=>{setBindings(value);setChecked('');setServerReport([]);confirmationKey.current='';}}/><label className={styles.name}>新工作流名称<Input aria-label="导入工作流名称" maxLength={200} value={name} disabled={!!busy} onChange={event=>{setName(event.target.value);confirmationKey.current='';migrationKey.current='';}}/></label><p className="hint">重新检查会重新解析文件并刷新受权候选；确认创建时，服务端才应用映射并再次校验流程。预览15分钟有效，过期请重新检查。模型凭据与连接秘密不会从文件直接启用。</p></>}
 </Modal>;
}
