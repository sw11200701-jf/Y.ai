'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Alert,App,Button,Collapse,Empty,Input,InputNumber,Pagination,Select,Space,Spin,Switch,Tag} from 'antd';
import {currentIdentityEpoch,Json,request,send} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {ErrorBanner,JsonView,Status} from './shared';
import SemanticDocumentJob from './semantic-document-job';
import ImageEvidenceReview from './image-evidence-review';
import {useSession} from './auth-gate';
import {hasPermission} from '@/lib/permissions';
import {useDataActions} from '@/lib/use-data-actions';
import ChunkExcelExport from './chunk-excel-export';
import CustomerChunkCard from './customer-chunk-card';
import {slicingAgents,builtinChunkerId} from '@/lib/semantic-document-client';
export default function DocumentChunks({document,versions,onChanged,onPublish,ruleParsing=true,onDirtyChange}:{onDirtyChange?:(dirty:boolean)=>void;document:Json;versions:Json[];ruleParsing?:boolean;onChanged:()=>Promise<void>;onPublish:(versionId:string)=>Promise<void>}){
 const {session}=useSession();const canConfigure=['chunker.config.view','chunker.config.read','chunker.config.manage'].some(key=>hasPermission(session.user,key));const canExecute=hasPermission(session.user,'resources.execute');const canMaintain=useDataActions('knowledge_document',document.id).includes('maintain');
 const {message,modal}=App.useApp();const [page,setPage]=useState<Json>();const [version,setVersion]=useState<string>();const [offset,setOffset]=useState(0);const [query,setQuery]=useState('');const [filter,setFilter]=useState('');const [enabled,setEnabled]=useState<string>('all');const [edits,setEdits]=useState<Record<string,string>>({});const [strategy,setStrategy]=useState('length');const [size,setSize]=useState(1000);const [overlap,setOverlap]=useState(100);const [busy,setBusy]=useState('');const [error,setError]=useState<string|FormattedError>('');const [loading,setLoading]=useState(true);const [refresh,setRefresh]=useState(0);const generation=useRef(0);const mutation=useRef(0);
 const [processingMode,setProcessingMode]=useState<'rule'|'model'>('model'),[modelOpened,setModelOpened]=useState(true),[modelJobActive,setModelJobActive]=useState(false),[imageReviewEditing,setImageReviewEditing]=useState(false);
 const [processOpen,setProcessOpen]=useState(false);
 const slicingOptions=useRef<HTMLDivElement>(null);
 const [agentId,setAgentId]=useState(builtinChunkerId);
 const [customAgents,setCustomAgents]=useState<{value:string;label:string}[]>([]);
 const [choiceError,setChoiceError]=useState<FormattedError>();
 useEffect(()=>{
  setCustomAgents([]);setChoiceError(undefined);
  if(!processOpen||processingMode!=='model'||!canMaintain)return;
  const controller=new AbortController();
  const epoch=currentIdentityEpoch();
  const current=()=>!controller.signal.aborted&&epoch===currentIdentityEpoch();
  void request<{items:{id:string;name:string}[]}>(`/builtin-agents/document-agent-choices?document_id=${encodeURIComponent(document.id)}`,{signal:controller.signal})
   .then(result=>{if(current())setCustomAgents(result.items.map(item=>({value:item.id,label:item.name})));},
    error=>{if(current())setChoiceError(formatError(error));});
  return()=>controller.abort();
 },[document.id,processOpen,processingMode,canMaintain]);
 const [historical,setHistorical]=useState(false);
 const [addition,setAddition]=useState<Json|undefined>();
 const activityChange=useCallback((active:boolean)=>{setModelJobActive(active);if(active)setProcessOpen(true);},[]);
 useEffect(()=>{if(page&&page.chunk_count===0)setProcessOpen(true);},[page?.version_id,page?.chunk_count]);
 const dirty=Object.keys(edits).length>0||!!addition;const [overview,setOverview]=useState<Json>(document.overview||{});
 const [overviewEdited,setOverviewEdited]=useState(false);
 const notify=useRef(onDirtyChange);notify.current=onDirtyChange;
 useEffect(()=>{notify.current?.(dirty||overviewEdited||imageReviewEditing);},[dirty,overviewEdited,imageReviewEditing]);
 useEffect(()=>()=>notify.current?.(false),[]);
 useEffect(()=>{const id=++generation.current;setLoading(true);setPage(undefined);setError('');const params=new URLSearchParams({offset:String(offset),limit:'20',q:filter});if(version)params.set('version_id',version);if(enabled!=='all')params.set('enabled',enabled);void request(`/knowledge/documents/${document.id}/chunks?${params}`).then(result=>{if(id===generation.current)setPage(result);}).catch(e=>{if(id===generation.current)setError(formatError(e));}).finally(()=>{if(id===generation.current)setLoading(false);});return()=>{generation.current++;};},[document.id,version,offset,filter,enabled,refresh]);
 useEffect(()=>()=>{mutation.current++;},[]);
 async function act(key:string,fn:()=>Promise<void>){setBusy(key);setError('');try{await fn();}catch(e){setError(formatError(e));}finally{setBusy('');}}
 async function discard(){if(dirty&&!await new Promise<boolean>(resolve=>modal.confirm({title:'切片文字尚未保存',content:'切换后将放弃本次文字修改。',centered:true,okText:'放弃修改',cancelText:'继续编辑',onOk:()=>resolve(true),onCancel:()=>resolve(false)})))return false;setEdits({});setAddition(undefined);return true;}
 async function revise(chunk:Json,change:Json){const id=mutation.current;const result=change.text!==undefined?await send(`/knowledge/documents/${document.id}/revisions`,{base_version_id:page?.version_id,corrections:Object.entries(edits).map(([chunk_id,text])=>({chunk_id,text}))}):await send(`/knowledge/documents/${document.id}/chunks/${chunk.id||chunk.chunk_id}`,{base_version_id:page?.version_id,...change},'PATCH');if(id!==mutation.current)return;setEdits({});setVersion(result.id);setHistorical(false);setOffset(0);setRefresh(v=>v+1);await onChanged();message.success('已保存最新知识版本，发布后检索生效；导出包含本次修改');}
 async function manage(body:Json){const result=await send(`/knowledge/documents/${document.id}/revisions`,{base_version_id:page?.version_id,...body});setAddition(undefined);setVersion(result.id);setHistorical(false);setOffset(0);setRefresh(v=>v+1);await onChanged();message.success('已保存最新知识版本');}
 async function parseRules(options:{strategy:string;chunk_size:number;chunk_overlap:number}){
   if(!canMaintain||!ruleParsing||loading||!page||busy||modelJobActive||imageReviewEditing||historical||!await discard())return;
   await act('parse',async()=>{
     const result=await send(`/knowledge/documents/${document.id}/${page.version_id?'rechunk':'parse'}`,options);
     setVersion(result.id);setHistorical(false);setOffset(0);setRefresh(v=>v+1);
     await onChanged();
   });
 }
 const step=!page?.version_id?'待生成草稿':page.version_status==='published'?'已发布':'待检查与发布';
 const stepHelp=!page?.version_id?'选择一种方式生成草稿。模型切片需要可用模型，规则解析无需模型。':page.version_status==='published'?'此版本可供有权限的用户和智能体检索。':'检查原文与语义。草稿现在可导出，发布后才会更新检索结果。';
 return <div className="document-chunks"><ErrorBanner error={error}/>{error&&<Button disabled={!!busy||modelJobActive} onClick={async()=>{if(await discard()){setVersion(undefined);setHistorical(false);setOffset(0);setRefresh(v=>v+1);await onChanged();}}}>读取最新知识</Button>}<div className="panel-heading"><h3>知识管理</h3><Space wrap><Select aria-label="切片版本" placeholder="当前草稿或发布版本" allowClear value={version} style={{minWidth:190}} options={versions.map(v=>({value:v.id,label:`版本 ${v.version||v.version_number||versions.indexOf(v)+1} · ${v.status==='published'?'已发布':'草稿'}`}))} onChange={async v=>{if(await discard()){setVersion(v);setHistorical(!!v);setOffset(0);}}}/><Button type="primary" disabled={!canMaintain||!page?.version_id||dirty||imageReviewEditing||overviewEdited||(!!busy||modelJobActive)||page?.version_status==='published'} onClick={()=>void act('publish',async()=>{await onPublish(page!.version_id);setRefresh(v=>v+1);})}>发布</Button></Space></div>
  <p className="hint" role="status">{dirty||overviewEdited||imageReviewEditing?'有内容还未保存。请先保存修改，再发布。':
     !canMaintain?'如需修改或发布，请联系知识库负责人。':
     page?.version_status==='published'?'这版文档已发布，可以在知识库里检索。':
     page?.version_id?'已生成草稿。请核对段落与原文，确认后点击“发布”。':
     ruleParsing?'只需按原文分段时，选“按段落生成草稿”。需要按含义整理时，可以选择模型处理。':'请检查文档处理方式，先生成草稿。'}</p>
 {!loading&&page&&<Alert type="info" showIcon message={step} description={stepHelp}
   action={!page.version_id&&canMaintain?<Space wrap>
     {ruleParsing&&<Button loading={busy==='parse'} disabled={!!busy||dirty||modelJobActive||imageReviewEditing}
       onClick={()=>void parseRules({strategy:'paragraph',chunk_size:1000,chunk_overlap:0})}>按段落生成草稿</Button>}
     {canExecute&&<Button type="primary" disabled={!!busy||modelJobActive} onClick={()=>{setProcessingMode('model');setModelOpened(true);setProcessOpen(true);slicingOptions.current?.focus();}}>使用模型切片</Button>}
   </Space>:undefined}/>}
 <ChunkExcelExport onRefresh={()=>{setVersion(undefined);setHistorical(false);setOffset(0);setRefresh(v=>v+1);void onChanged();}} latest={!historical} documentId={document.id} versionId={loading?undefined:page?.version_id} versionStatus={page?.version_status} chunkCount={page?.chunk_count} disabled={dirty||!!busy||modelJobActive||loading}/>
 <div ref={slicingOptions} tabIndex={-1}><Collapse activeKey={processOpen?["process"]:[]} onChange={keys=>setProcessOpen(keys.includes("process"))} items={[{key:"process",label:modelJobActive?"切片处理中":"切片设置",forceRender:true,children:<> <label>文档处理方式<Select aria-label="文档处理方式" value={processingMode} disabled={!!busy||dirty||modelJobActive} options={[{value:'rule',label:'规则解析（无需模型）',disabled:!ruleParsing},{value:'model',label:'模型理解全文并生成草稿'}]} onChange={mode=>{setProcessingMode(mode);if(mode==='model')setModelOpened(true);}}/></label>{modelOpened&&<div hidden={processingMode!=='model'}>{canConfigure&&<a href="/?page=chunker-settings" target="_blank" rel="noopener noreferrer">知识切片配置 ↗</a>}<Collapse items={[{key:"images",label:"图片核查",forceRender:true,children:<ImageEvidenceReview key={document.id} documentId={document.id} disabled={!canMaintain||dirty||!!busy||modelJobActive} onEditingChange={setImageReviewEditing}/>}]} /><label>切片智能体<Select aria-label="切片智能体" value={agentId} disabled={!!busy||dirty||modelJobActive} options={[...slicingAgents,...customAgents]} onChange={setAgentId}/></label><ErrorBanner error={choiceError}/><p className="hint">文档保留长文条件与上下文；表格保留完整业务表和合并范围；PPT整合同一场景的多页内容。可手动选择适合内容的策略。</p><SemanticDocumentJob agentId={agentId} documentId={document.id} disabled={!canMaintain||!canExecute||dirty||imageReviewEditing||!!busy} onActivityChange={activityChange} onViewDraft={id=>{setVersion(id);setHistorical(false);setOffset(0);setRefresh(v=>v+1);void onChanged();}}/></div>}</>}]} /></div>
 <Collapse items={[{key:'overview',label:'编辑文档主题与概述',children:<><div className="field-grid">{[['topic','主题'],['subject','主体'],['period','期间']].map(([key,label])=><label key={key}>{label}<Input value={overview[key]||''} onChange={e=>{setOverviewEdited(true);setOverview(v=>({...v,[key]:e.target.value}));}}/></label>)}</div><label>概述<Input.TextArea rows={3} maxLength={2000} value={overview.summary||''} onChange={e=>{setOverviewEdited(true);setOverview(v=>({...v,summary:e.target.value}));}}/></label><Button disabled={!canMaintain||(!!busy||modelJobActive)||dirty} onClick={()=>void act('overview',async()=>{await send(`/knowledge/documents/${document.id}/overview`,{topic:overview.topic||'',subject:overview.subject||'',period:overview.period||'',summary:overview.summary||''},'PATCH');setOverviewEdited(false);await onChanged();})}>保存概述修订</Button><p className="hint">发布新版本后，概述才用于知识库定位。</p></>},{key:'parse',label:'规则解析高级设置',children:<><div className="toolbar"><Select aria-label="切片策略" value={strategy} onChange={setStrategy} options={[{value:'length',label:'按长度切片'},{value:'paragraph',label:'按自然段落'}]}/><label>每片字符数 <InputNumber aria-label="每片字符数" min={100} max={2000} value={size} onChange={v=>{if(v)setSize(v);}}/></label><label>重叠字符 <InputNumber aria-label="重叠字符数" min={0} max={Math.min(200,Math.floor(size/2))} value={overlap} onChange={v=>setOverlap(v||0)}/></label><Button loading={busy==='parse'} disabled={!canMaintain||loading||!page||historical||!!busy||modelJobActive||imageReviewEditing||overlap>Math.min(200,size/2)} onClick={()=>void parseRules({strategy,chunk_size:size,chunk_overlap:overlap})}>{page?.version_id?'按规则重新切片为新版本':'按规则解析文档'}</Button></div><p className="hint">重切片保留旧版本和原始文件。当前检索按关键词匹配，未配置向量索引或扫描件 OCR。</p></>}].filter(item=>item.key!=='parse'||processingMode==='rule')} />
 {addition&&<section className="chunk-card" aria-label="新增知识"><h4>新增知识</h4><p className="hint">沿用所选知识的原文件来源；人工补充会单独留存修订记录，不计为模型原始产出。</p><Input aria-label="新增知识主题" maxLength={200} placeholder="主题" value={addition.topic} onChange={e=>setAddition(v=>({...v,topic:e.target.value}))}/><Input.TextArea aria-label="新增知识语义" maxLength={32700} autoSize={{minRows:5,maxRows:18}} value={addition.text} onChange={e=>setAddition(v=>({...v,text:e.target.value}))}/><Space><Button type="primary" disabled={!canMaintain||!!busy||!addition.text?.trim()} onClick={()=>void act('add',()=>manage({additions:[addition]}))}>保存新增知识</Button><Button disabled={!!busy} onClick={()=>setAddition(undefined)}>取消</Button></Space></section>}
 <div className="catalog-toolbar"><Input.Search aria-label="搜索文档切片" placeholder="搜索语义、关键词或原文" value={query} onChange={e=>setQuery(e.target.value)} onSearch={async value=>{if(await discard()){setFilter(value);setOffset(0);}}}/><Select aria-label="切片启用筛选" value={enabled} options={[{value:'all',label:'全部切片'},{value:'true',label:'已启用'},{value:'false',label:'已停用'}]} onChange={async v=>{if(await discard()){setEnabled(v);setOffset(0);}}}/></div>
 {loading?<Spin tip="正在读取切片"><div style={{minHeight:100}}/></Spin>:<><p className="subtle">{filter||enabled!=='all'?`找到 ${page?.total||0} 条`:`共 ${page?.chunk_count||0} 条切片`}</p>{!(page?.items||[]).length?<Empty description={page?.version_id?'没有符合条件的切片':processingMode==='model'?'文档尚无切片':'文档尚未规则解析，请明确选择参数后处理'}/>:page?.items.map((c:Json,i:number)=>{const id=c.id||c.chunk_id;return <CustomerChunkCard key={id} chunk={c} sequence={c.sequence||offset+i+1} canEdit={canMaintain} disabled={!!busy||modelJobActive||(dirty&&edits[id]===undefined)} draft={edits[id]} onDraft={text=>setEdits(v=>({...v,[id]:text}))} onCancel={()=>setEdits(v=>{const next={...v};delete next[id];return next;})} onSave={()=>void act('revision',()=>revise(c,{text:edits[id]}))} onToggle={()=>void act('enable',()=>revise(c,{enabled:c.enabled===false}))} onAdd={()=>setAddition({source_chunk_id:id,topic:'',text:''})} onDelete={()=>modal.confirm({title:'删除这条知识？',content:'会保存为新版本，历史知识仍可追溯。发布后从当前检索移除。',okText:'删除并保存',cancelText:'取消',onOk:()=>act('delete',()=>manage({deletions:[id]}))})}/>;})}<Pagination size="small" current={Math.floor(offset/20)+1} pageSize={20} total={page?.total||0} showSizeChanger={false} onChange={async p=>{if(await discard())setOffset((p-1)*20);}}/></>}
 {document.last_processing?.status==='failed'&&<ErrorBanner error={document.last_processing.error||'上次解析未完成，请检查文件或参数后重试。'}/>}</div>;
}
