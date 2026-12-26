'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Alert,Button,Empty} from 'antd';
import {DownloadOutlined} from '@ant-design/icons';
import {currentIdentityEpoch,time} from '@/lib/api';
import {errorMessage} from '@/lib/errors';
import {downloadRunArtifact,runArtifacts,type RunArtifact} from '@/lib/artifact-files';
const policyEvents=['zhangpu:permissions-changed','zhangpu:data-policy-changed','zhangpu:session-expired','zhangpu:access-denied'];
const formats: Record<RunArtifact['type'],string> = {
  docx:'Word 文档', xlsx:'Excel 工作簿', pptx:'演示文稿', png:'PNG 图片', pdf:'PDF 文档',
};

function displaySize(bytes:number) {
  if(bytes<1024) return bytes+' 字节';
  const mb=bytes>=1024*1024;
  return (bytes/(mb?1024*1024:1024)).toLocaleString('zh-CN',{maximumFractionDigits:1})+(mb?' MB':' KB');
}

function fileTitle(file:RunArtifact) {
  // Only translate filenames belonging to the built-in synthetic finance example.
  if(!file.artifact_kind){
    if(file.filename==='synthetic-annual-analysis.xlsx')return '年度财务分析明细';
    if(file.filename==='synthetic-annual-analysis.docx')return '年度财务分析报告';
    if(file.filename==='synthetic-trend.png')return '年度指标趋势图';
  }
  const title=file.filename.replace(/\.(docx|xlsx|pptx|png|pdf)$/i,'');
  const label=file.artifact_kind==='generated_document'?title.replace(/^文档-/,''):title;
  return label || file.filename;
}

function FileRow({file,loading,get}:{file:RunArtifact;loading:boolean;get:()=>void}) {
  const label=formats[file.type];
  const ext=file.type.toUpperCase();
  const name=fileTitle(file);
  return <article aria-label={'运行文件：'+file.filename} className="report-file" data-format={file.type}>
    <div className="file-info">
      <span className="file-paper" aria-hidden="true">
        <svg viewBox="0 0 40 46" width="40" height="46" fill="none">
          <path d="M10 2H24L36 14V37C36 41 34 43 30 43H10C6 43 4 41 4 37V8C4 4 6 2 10 2Z" fill="currentColor" opacity=".105"/>
          <path d="M24 2V9C24 12 26 14 29 14H36" fill="currentColor" opacity=".22"/>
          <path d="M11 17H21M11 21H28" stroke="currentColor" strokeWidth="1.65" opacity=".6" strokeLinecap="round"/>
        </svg>
        <b>{ext}</b>
      </span>
      <div className="file-name">
        <strong title={file.filename}>{name}</strong>
        <span>{label}<i aria-hidden="true"> · </i>{displaySize(file.size_bytes)}</span>
      </div>
      <Button type="text" loading={loading} icon={<DownloadOutlined aria-hidden="true"/>}
         aria-label={'下载 '+ext+' · '+name} onClick={get}>下载</Button>
    </div>
    <details className="file-origin">
      <summary>文件详情</summary>
      <dl>
        <div><dt>文件名</dt><dd>{file.filename}</dd></div>
        <div><dt>生成时间</dt><dd>{time(file.created_at)}</dd></div>
        <div><dt>文件大小</dt><dd>{file.size_bytes.toLocaleString('zh-CN')} 字节</dd></div>
        {file.artifact_kind==='generated_document'?
          <div><dt>关联来源</dt><dd>{file.data_sources.length?file.data_sources.length+' 项':'未关联数据源'}</dd></div>:
          <div><dt>文件来源</dt><dd>财务报告</dd></div>}
      </dl>
      <details className="file-check">
        <summary>查看校验与来源编号</summary>
        <dl>
          <div><dt>文件校验值<br/>(SHA-256)</dt><dd>{file.sha256}</dd></div>
          <div><dt>运行编号</dt><dd>{file.run_id}</dd></div>
          {file.artifact_kind==='generated_document'?<>
            <div><dt>文件类型</dt><dd>{file.mime_type}</dd></div>
            <div><dt>生成版本</dt><dd>{file.renderer_version}</dd></div>
            <div><dt>内容校验值</dt><dd>{file.input_sha256}</dd></div>
            {file.data_sources.map((s,i)=><div key={i}><dt>来源 {i+1}</dt><dd>{s.kind} · {s.resource_id}</dd></div>)}
          </>:<div><dt>数据集编号</dt><dd>{file.dataset_id}</dd></div>}
        </dl>
      </details>
    </details>
  </article>;
}

export default function ArtifactFileCards({items,runId,onError}:{items:unknown[];runId?:string;onError:(message:string)=>void}){
 const [busy,setBusy]=useState<string[]>([]),[blocked,setBlocked]=useState(false);const alive=useRef(false),generation=useRef(0),pending=useRef(new Map<string,AbortController>()),report=useRef(onError);report.current=onError;
 const parsed=useMemo(()=>{try{return {files:runArtifacts(items,runId),error:''};}catch(e){return {files:[] as RunArtifact[],error:errorMessage(e)};}},[items,runId]);
 const signature=JSON.stringify(parsed.files);
 useEffect(()=>{if(parsed.error&&!blocked)report.current(parsed.error);},[parsed.error,blocked]);
 useEffect(()=>{alive.current=true;const invalidate=()=>{generation.current++;pending.current.forEach(c=>c.abort());pending.current.clear();setBusy([]);setBlocked(true);};policyEvents.forEach(name=>window.addEventListener(name,invalidate));return()=>{alive.current=false;generation.current++;pending.current.forEach(c=>c.abort());pending.current.clear();policyEvents.forEach(name=>window.removeEventListener(name,invalidate));};},[]);
 useEffect(()=>{generation.current++;pending.current.forEach(c=>c.abort());pending.current.clear();setBusy([]);},[signature,runId]);
 async function download(file:RunArtifact){if(blocked||pending.current.has(file.id))return;report.current('');const controller=new AbortController(),epoch=currentIdentityEpoch(),ticket=generation.current;pending.current.set(file.id,controller);setBusy(v=>[...v,file.id]);try{await downloadRunArtifact(file,controller.signal);}catch(e){if(alive.current&&!controller.signal.aborted&&ticket===generation.current&&epoch===currentIdentityEpoch())report.current(errorMessage(e));}finally{if(pending.current.get(file.id)===controller){pending.current.delete(file.id);if(alive.current)setBusy(v=>v.filter(id=>id!==file.id));}}}
 if(blocked)return <Alert type="info" message="权限或会话已变化，请重新打开运行以读取文件信息"/>;
 if(parsed.error)return <Alert type="warning" message="无法核对文件信息，请重新打开本次运行" description={parsed.error}/>;
 if(!parsed.files.length)return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本次运行尚无文件"/>;
 return <div className="report-files" role="group" aria-label="输出文件">
   <div className="file-count">{parsed.files.length} 个文件</div>
   <div className="file-list">
     {parsed.files.map(file=><FileRow key={file.id} file={file}
       loading={busy.includes(file.id)} get={()=>void download(file)}/>)}
   </div>
 </div>;
}
