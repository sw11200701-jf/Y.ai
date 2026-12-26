'use client';
import {checkedFields,useDraftDialog} from './form-guide';
import CatalogTrash from './catalog-trash';
import { dataSectionLabels } from '@/lib/ui-labels';
import { formatError, errorMessage, type FormattedError } from '@/lib/errors';
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Checkbox, Collapse, Empty, Form, Input, Modal, Popconfirm, Select, Skeleton, Space, Table, Tabs, Tag } from 'antd';
import { ArrowLeftOutlined, BookOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { download, Json, list, request, send, time } from '@/lib/api';
import { ErrorBanner, JsonView, PageTitle, Status } from './shared';
import KnowledgeOverview from './knowledge-overview';
import {KnowledgeRemove,KnowledgeRecycleBin} from './knowledge-lifecycle';
import DataAccessPanel from './data-access-panel';
import {useDataActions} from '@/lib/use-data-actions';
import {useSession} from './auth-gate';
import {hasPermission} from '@/lib/permissions';
import type { DataRoute } from '@/lib/data-route';
import DocumentChunks from './document-chunks';
import { workingPreview, sourceColumns } from '@/lib/knowledge-view';
export default function DataCenter({governance=false,route,onRouteChange}:{governance?:boolean;route?:DataRoute;onRouteChange?:(route:DataRoute)=>void}){
  const {session}=useSession();const mayExecute=hasPermission(session.user,'resources.execute');
  const {message}=App.useApp();const [bases,setBases]=useState<Json[]>([]);const [base,setBase]=useState<Json>();const [documents,setDocuments]=useState<Json[]>([]);const [datasets,setDatasets]=useState<Json[]>([]);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState('');const [error,setError]=useState<string|FormattedError>('');const [search,setSearch]=useState('');const [tab,setTab]=useState(governance?'datasets':'documents');const libraryKey=useRef('');const detailSequence=useRef(0);const viewGeneration=useRef(0);const [libraryBatches,setLibraryBatches]=useState<Json[]>([]);
  const [knowledgeRevision,setKnowledgeRevision]=useState(0);const [create,setCreate]=useState(false);const [form]=Form.useForm();const [datasetOpen,setDatasetOpen]=useState(false);const [datasetForm]=Form.useForm();const [file,setFile]=useState<File>();const [sheet,setSheet]=useState('');const [uploadProfile,setUploadProfile]=useState('portable-slicing-1.0.0');
  const [uploadProfiles,setUploadProfiles]=useState<Json[]>([]);
  const [uploadFormatError,setFormatError]=useState<FormattedError>();
  const [formatAttempt,setFormatAttempt]=useState(0);
  const [formatGuidance,setFormatGuidance]=useState<Record<string,string>>({});
  const [formatRoutes,setFormatRoutes]=useState<Record<string,string>>({});
  const uploadContract=uploadProfiles.find(profile=>profile.profile===uploadProfile);
  const allowedFormats=Object.keys(uploadContract?.rule_formats||uploadContract?.formats||{});
  const ruleFormats=uploadProfiles.find(profile=>profile.profile==='legacy')?.rule_formats;
  const extension=(name:string)=>name.slice(Math.max(0,name.lastIndexOf('.'))).toLowerCase();
  const [resource,setResource]=useState<Json>();const [kind,setKind]=useState<'documents'|'datasets'>('documents');const [versions,setVersions]=useState<Json[]>([]);const [batch,setBatch]=useState<Json>();const [searchText,setSearchText]=useState('');const [searchResult,setSearchResult]=useState<Json>();const [access,setAccess]=useState<Json>();const [grants,setGrants]=useState<Json[]>([]);const [cascade,setCascade]=useState(false);const [corrections,setCorrections]=useState<Json[]>([]);const [chunkEdits,setChunkEdits]=useState<Record<string,string>>({});
  const libraryDraft=useDraftDialog(create,!!busy,'知识库信息',()=>{setCreate(false);setError('');});
  const datasetDraft=useDraftDialog(datasetOpen,!!busy,'数据集设置',()=>{setDatasetOpen(false);setError('');});
  async function act(key:string,fn:()=>Promise<void>){setBusy(key);setError('');try{await fn();}catch(e){if(key==='revise'||key==='revision')throw e;setError(formatError(e));}finally{setBusy('');}}
  async function load(signal?:AbortSignal){setLoading(true);try{setBases(await list('/knowledge-bases',{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)}));}finally{if(!signal?.aborted&&!libraryKey.current)setLoading(false);}}
  useEffect(()=>{
    const controller=new AbortController();
    void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(formatError(e));});
    return()=>controller.abort();
  },[]);
  const needsFormats=!!base&&tab==='documents'&&!uploadProfiles.length;
  useEffect(()=>{
    if(!needsFormats)return;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
    setFormatError(undefined);
    void request('/knowledge/capabilities',{signal}).then(capability=>{
      if(controller.signal.aborted)return;
      const profiles=capability.upload_profiles||[];
      setUploadProfiles(profiles);
      setFormatGuidance(capability.format_guidance||{});
      setFormatRoutes(capability.format_routes||{});
      setUploadProfile(current=>profiles.some((p:Json)=>p.profile===current)?current:profiles[0]?.profile||current);
    }).catch(e=>{if(!controller.signal.aborted)setFormatError(formatError(e));});
    return()=>controller.abort();
  },[needsFormats,formatAttempt]);
  useEffect(()=>{if(route?.resource){if(libraryKey.current!==route.resource)void act('open',()=>open(route.resource!));}else if(libraryKey.current){libraryKey.current='';clearLibraryState();setBase(undefined);setError('');void act('load',load);}
    const next=['documents','search','access'].includes(route?.tab||'')?route!.tab!:'documents';
    if(next!==tab){
      viewGeneration.current++;
      detailSequence.current++;
      setResource(undefined);setFile(undefined);setBatch(undefined);setSearchResult(undefined);setTab(next);
    }},[route?.resource,route?.tab]);
  function navigateLibrary(id?:string,nextTab='documents'){if(onRouteChange)onRouteChange({section:'knowledge',resource:id,tab:id?nextTab:undefined});else if(id){
      if(libraryKey.current!==id)void act('open',()=>open(id));
      setTab(nextTab);
    }else{libraryKey.current='';clearLibraryState();setBase(undefined);void act('load',load);}}
  function clearLibraryState(){detailSequence.current++;viewGeneration.current++;setDocuments([]);setDatasets([]);setLibraryBatches([]);setResource(undefined);setVersions([]);setBatch(undefined);setFile(undefined);setSheet('');setSearchResult(undefined);setSearchText('');setAccess(undefined);setGrants([]);setCorrections([]);setChunkEdits({});}
  async function refreshLibrary(id:string){const [b,d,s]=await Promise.all([request(`/knowledge-bases/${id}`),list(`/knowledge-bases/${id}/documents`),governance?list(`/knowledge-bases/${id}/datasets`):Promise.resolve([])]);if(libraryKey.current!==id)return;setBase(b);setDocuments(d);setDatasets(s);if(governance){const batches=await list(`/knowledge-bases/${id}/batches`);if(libraryKey.current===id)setLibraryBatches(batches);}}
  async function open(id:string){libraryKey.current=id;clearLibraryState();setLoading(true);setError('');setBase(undefined);try{await refreshLibrary(id);}finally{if(libraryKey.current===id)setLoading(false);}}
  async function detail(type:'documents'|'datasets',id:string){const kb=libraryKey.current;const sequence=++detailSequence.current;await act('detail',async()=>{setResource(undefined);setBatch(undefined);setVersions([]);setCorrections([]);setChunkEdits({});setKind(type);const[r,v]=await Promise.all([request(`/knowledge/${type}/${id}`),list(`/knowledge/${type}/${id}/versions`)]);let preview:Json={};if(type==='documents'&&(r.draft_version_id||r.published_version_id))preview=await request(`/knowledge/versions/${r.draft_version_id||r.published_version_id}`);if(kb!==libraryKey.current||sequence!==detailSequence.current)return;setResource({...r,...(preview.preview?{preview:preview.preview,preview_version_id:preview.id,chunk_count:preview.chunk_count}:{})});setVersions(v);if(type==='datasets'&&r.draft_batch_id){const value=await request(`/knowledge/batches/${r.draft_batch_id}`);if(kb===libraryKey.current&&sequence===detailSequence.current)setBatch(value);}});}
  async function refreshPublished(type:'documents'|'datasets',id:string,kbId:string){const root=await request(`/knowledge/${type}/${id}`);if(libraryKey.current!==kbId)return;setResource(current=>current?.id===id?{...current,...root}:current);await refreshLibrary(kbId);setKnowledgeRevision(value=>value+1);}
  async function uploadDocument(){if(!base||!file||!maintainBase)return;await act('upload',async()=>{const data=new FormData();data.append('file',file);const kb=base.id;if(!uploadContract)throw Error('文件格式清单尚未加载，请刷新后重试。');
    const suffix=extension(file.name);
    if(!allowedFormats.includes(suffix)){
      const hint=formatGuidance[suffix]||(formatRoutes[suffix]?'请切换到知识切片助手。':'请按上传区列出的格式重新导出文件。');
      throw Error(hint);
    }
    if(!file.size)throw Error('文件为空，请选择有内容的文件。');
    if(file.size>uploadContract.max_bytes)throw Error(`文档超过${uploadContract.max_bytes/1024/1024}MB，请选择其他文件`);const uploaded=await request(`/knowledge-bases/${kb}/documents${uploadProfile==='legacy'?'':'?profile='+encodeURIComponent(uploadProfile)}`,{method:'POST',body:data});
    if(libraryKey.current!==kb)return;
    setFile(undefined);setFileKey(value=>value+1);
    message.success('文件已上传。请选择处理方式，检查草稿后再发布。');
    const view=viewGeneration.current;
    await refreshLibrary(kb);
    if(libraryKey.current===kb&&viewGeneration.current===view)await detail('documents',uploaded.id);});}
  const baseActions=useDataActions('knowledge_base',base?.id);const resourceActions=useDataActions(resource?kind==='documents'?'knowledge_document':'knowledge_dataset':undefined,resource?.id);const maintainBase=baseActions.includes('maintain'),maintainResource=resourceActions.includes('maintain');
  async function removedDocument(id:string){detailSequence.current++;viewGeneration.current++;setResource(current=>current?.id===id?undefined:current);setSearchResult(undefined);if(base)await refreshLibrary(base.id);setKnowledgeRevision(v=>v+1);}
  async function removedLibrary(){libraryKey.current='';clearLibraryState();setBase(undefined);navigateLibrary();await load();}
  const matching=bases.filter(item=>`${item.name} ${item.description||''}`.toLowerCase().includes(search.trim().toLowerCase()));
  const documentDirty=useRef(false);
  const documentDialog=useDraftDialog(!!resource,!!busy,'资料修改',()=>{
    detailSequence.current++;setResource(undefined);setFile(undefined);setError('');documentDirty.current=false;
  },()=>documentDirty.current||!!corrections.length);
  const [fileKey,setFileKey]=useState(0);
  const nameCounts = new Map<string, number>();
  for (const item of bases) {
    const key = String(item.name || '').normalize('NFKC').trim().toLocaleLowerCase('zh-CN');
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  const chunks=resource?.chunks||resource?.latest_version?.chunks||(Array.isArray(resource?.preview)?resource.preview:resource?.preview?.chunks)||[];
  return <><PageTitle eyebrow="KNOWLEDGE LIBRARY" title={governance?'导入与治理':dataSectionLabels.knowledge} description={governance?'在所选知识库中检查字段、修订数据并管理真实批次。':'上传资料，为智能体和工作流提供回答依据。'} action={!base&&<Space><KnowledgeRecycleBin onChanged={load}/><Button type="primary" icon={<PlusOutlined/>} onClick={()=>{setError('');form.resetFields();setCreate(true);}}>新建知识库</Button></Space>}/><ErrorBanner error={error}/>{error&&<Button onClick={()=>void act('reload',async()=>{if(route?.resource)await open(route.resource);else await load();})}>{typeof error==='object'&&error.message.includes('避免重复')?'刷新列表核对':'重新读取列表'}</Button>}
  {loading?<Skeleton active paragraph={{rows:6}}/>:!base?<><div className="catalog-toolbar"><Input prefix={<SearchOutlined/>} aria-label="搜索知识库" placeholder="搜索知识库名称和说明" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="service-grid">{matching.map(b=><div className="catalog-resource" key={b.id}><button className="panel knowledge-card" disabled={b.access?.read===false} title={b.access?.read===false?'仅目录可见，没有读取权限':undefined} onClick={()=>navigateLibrary(b.id)}><span className="resource-icon purple"><BookOutlined/></span><h3>{b.name}</h3><p className="subtle">{b.metadata_only?'仅目录可见':b.description||''}</p><Status value={b.status || 'draft'}/><small className="subtle">{time(b.updated_at||b.created_at)}{(nameCounts.get(String(b.name || '').normalize('NFKC').trim().toLocaleLowerCase('zh-CN')) || 0) > 1 && <> · {String(b.id).slice(-8)}</>}</small></button><CatalogTrash item={b} reload={load}/></div>)}</div>{!matching.length&&!error&&<section className="panel"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={search.trim()?'找不到匹配的知识库':'存放制度、合同等文档，回答问题时可回看原文。'}>
            {search.trim()?<Button onClick={()=>setSearch('')}>清除搜索</Button>:<Button type="primary" onClick={()=>{setError('');form.resetFields();setCreate(true);}}>创建第一个知识库</Button>}
          </Empty></section>}</>:<><div className="library-breadcrumb"><Button icon={<ArrowLeftOutlined/>} onClick={()=>navigateLibrary()}>全部知识库</Button><strong>{base.name}</strong><span className="subtle">{base.description}</span><Space><KnowledgeRecycleBin key={base.id} libraryId={base.id} onChanged={()=>refreshLibrary(base.id)}/><KnowledgeRemove kind="knowledge_base" id={base.id} onRemoved={removedLibrary} onError={setError}/></Space></div><KnowledgeOverview key={`${base.id}:${knowledgeRevision}`} libraryId={base.id}/><Tabs className="knowledge-tabs" activeKey={tab} onChange={value=>navigateLibrary(base.id,value)} items={[
  {key:'documents',label:'文档',children:<section className="panel"><div className="panel-heading"><h2>库内文档</h2><Tag>上传 → 解析与检查 → 发布</Tag></div>{uploadFormatError&&<><ErrorBanner error={uploadFormatError}/><Button size="small" onClick={()=>setFormatAttempt(value=>value+1)}>重试读取上传格式</Button></>}<div className="toolbar"><Select aria-label="文档处理方式" value={uploadProfile} disabled={!maintainBase||!uploadProfiles.length}
       options={[...uploadProfiles].sort((a,b)=>Number(a.profile==='legacy')-Number(b.profile==='legacy')).map(p=>({value:p.profile,label:`${p.profile==='legacy'?'兼容上传':'标准上传'} · ${p.max_bytes/1024/1024}MB`}))}
       onChange={value=>{setUploadProfile(value);setFile(undefined);}}/>
     <input key={uploadProfile+fileKey} aria-label="上传知识文档" disabled={!maintainBase||!uploadContract} type="file"
       accept={allowedFormats.join(',')} onChange={e=>setFile(e.target.files?.[0])}/>
     <Button type="primary" disabled={!maintainBase||!file||!uploadContract||!!busy} loading={busy==='upload'} onClick={()=>void uploadDocument()}>上传到本知识库</Button>
   </div>
   {uploadContract&&<div className="hint">
     {!maintainBase&&<p>如需上传，请联系知识库负责人开通维护权限。</p>}
     <p>当前可上传 {allowedFormats.join('、')}。</p>
     {uploadProfile!=='legacy'&&[...new Set(Object.values(formatRoutes))].map(agent=><p key={agent}>
       {agent}处理 {allowedFormats.filter(suffix=>formatRoutes[suffix]===agent).join('、')}。
     </p>)}
     {allowedFormats.includes('.doc')&&<p>旧版 Word .doc 需要本机转换环境，.docx 可直接解析。</p>}
     {Object.keys(formatGuidance).length>0&&<details><summary>其他格式如何上传</summary>
       <ul>{Object.entries(formatGuidance).map(([suffix,hint])=><li key={suffix}><code>{suffix}</code> {hint}</li>)}</ul>
     </details>}
   </div>}
   <Table<Json> locale={{emptyText:maintainBase?'还没有文档。选择文件后点击“上传到本知识库”。':'暂时没有可查看的文档。'}} rowKey="id" dataSource={documents} scroll={{x:700}} columns={[{title:'文档',dataIndex:'filename',render:(v,d)=><Button type="link" disabled={d.access?.read===false} onClick={()=>void detail('documents',d.id)}>{v||d.name}</Button>},{title:'状态',dataIndex:'status',render:v=><Status value={v}/>},{title:'版本',dataIndex:'published_version_id',render:v=>v?'已发布':'待检查'},{title:'更新时间',dataIndex:'updated_at',render:time},{title:'操作',render:(_,d)=><Space><Button size="small" disabled={d.access?.read===false} onClick={()=>void detail('documents',d.id)}>分段与版本</Button><KnowledgeRemove kind="knowledge_document" id={d.id} onRemoved={()=>removedDocument(d.id)} onError={setError}/></Space>}]} /></section>},
  {key:'datasets',label:'数据集与质量',children:<section className="panel"><div className="panel-heading"><h2>通用数据集</h2><Button disabled={!maintainBase} icon={<PlusOutlined/>} onClick={()=>{datasetForm.resetFields();datasetForm.setFieldsValue({dataset_type:'generic',schema_fields:[],quality_rules:{unique_rows:true}});setDatasetOpen(true);}}>定义数据集</Button></div><Table<Json> rowKey="id" dataSource={datasets} columns={[{title:'名称',dataIndex:'name',render:(v,d)=><Button type="link" disabled={d.access?.read===false} onClick={()=>void detail('datasets',d.id)}>{v}</Button>},{title:'类型',dataIndex:'dataset_type',render:v=>v==='finance'?'财务样例':'通用数据'},{title:'状态',dataIndex:'status',render:v=><Status value={v}/>},{title:'操作',render:(_,d)=><Button size="small" onClick={()=>void detail('datasets',d.id)}>字段、质量与批次</Button>}]} /></section>},
  {key:'search',label:'检索测试',children:<section className="panel"><h2>检索这个知识库</h2><p className="hint">输入原文中的关键词，例如“报销标准”。这里只查找你有权查看的、已启用并发布的资料。</p><div className="toolbar"><Input aria-label="知识检索问题" placeholder="输入要查找的内容" value={searchText} onChange={e=>{viewGeneration.current++;setSearchText(e.target.value);setSearchResult(undefined);}}/><Button type="primary" disabled={!searchText.trim()} loading={busy==='search'} onClick={()=>void act('search',async()=>{setSearchResult(undefined);const kb=base.id;const generation=viewGeneration.current;const result=await send('/knowledge/search',{query:searchText,knowledge_base_ids:[kb],top_k:5});if(kb===libraryKey.current&&generation===viewGeneration.current)setSearchResult(result);})}>检索测试</Button></div>{searchResult&&<><div className="yai-found">
              <b>找到 {searchResult.hits?.length||0} 条相关内容</b>
              <span>{searchResult.method==='keyword_overlap_v1'?'关键词匹配':'相关内容'}</span>
            </div>
            {(searchResult.hits||[]).map((hit:Json,i:number)=>{
              const doc=hit.document_id&&documents.find(d=>d.id===hit.document_id);
              const title=hit.filename||doc?.filename||doc?.name||('检索结果 '+(i+1));
              return <article className="search-hit yai-search-hit" key={i}>
                <strong>{title}</strong>
                {doc&&doc.access?.read!==false&&<Button size="small" type="link" onClick={()=>void detail('documents',doc.id)}>查看文档</Button>}
                <p>{hit.text||hit.chunk?.text}</p>
                <details><summary>查看来源</summary><dl className="yai-log-details">
                  <dt>文档</dt><dd>{hit.document_id||'—'}</dd>
                  <dt>版本</dt><dd>{hit.version_id||'—'}</dd>
                  <dt>片段</dt><dd>{typeof hit.source_ref==='string'?hit.source_ref:JSON.stringify(hit.source_ref||hit.source_refs||[])}</dd>
                </dl></details>
              </article>;
            })}{!searchResult.hits?.length&&<Empty description="没有找到相关内容。请换个关键词，或到“文档”确认资料已发布。"/>}<Collapse items={[{key:'source',label:'版本、切片与来源记录',children:<JsonView value={searchResult}/>}]} /></>}</section>},
  {key:'access',label:'设置权限',children:<section className="panel">{baseActions.includes('manage')?<DataAccessPanel key={base.id} kind="knowledge_base" resourceId={base.id}/>:<p>请联系知识库负责人调整查看或使用范围。</p>}</section>},

  ].filter(item=>governance?item.key==='datasets':item.key!=='datasets')}/></>}
  <Modal title="新建知识库" okText="创建知识库" maskClosable={false} open={create} confirmLoading={busy==='create'} onCancel={libraryDraft.close} onOk={()=>void act('create',async()=>{const v=await checkedFields(form);const b=await send('/knowledge-bases',v);libraryDraft.saved();setCreate(false);message.success('知识库已创建，可以上传文档了。');navigateLibrary(b.id);await load();})}><ErrorBanner error={error}/><Form onValuesChange={libraryDraft.mark} form={form} layout="vertical"><Form.Item name="name" label="名称" rules={[{required:true,whitespace:true,message:"请输入知识库名称"}]}><Input maxLength={120} placeholder="例如：产品与服务资料"/></Form.Item><Form.Item name="description" label="用途说明"><Input.TextArea/></Form.Item></Form></Modal>
  <Modal title="定义数据集与质量规则" okText="保存数据集" maskClosable={false} width="min(1150px,calc(100vw - 20px))" open={datasetOpen} confirmLoading={busy==='dataset-create'} onCancel={datasetDraft.close} onOk={()=>void act('dataset-create',async()=>{const v=await checkedFields(datasetForm);const d=await send(`/knowledge-bases/${base?.id}/datasets`,v);datasetDraft.saved();setDatasetOpen(false);if(base)await open(base.id);await detail('datasets',d.id);})}><ErrorBanner error={error}/><Form onValuesChange={datasetDraft.mark} form={datasetForm} layout="vertical"><div className="field-grid"><Form.Item name="name" label="数据集名称" rules={[{required:true}]}><Input/></Form.Item><Form.Item name="dataset_type" label="场景"><Select options={[{value:'generic',label:'通用数据'},{value:'finance',label:'财务样例 · 标准模板'}]}/></Form.Item></div><DatasetFields/><Form.Item name={['quality_rules','unique_rows']} valuePropName="checked"><Checkbox>整行去重检查</Checkbox></Form.Item></Form></Modal>
  <Modal title={resource?.filename||resource?.name||'资源治理'} width="min(1200px,calc(100vw - 20px))" open={!!resource} maskClosable={false} footer={<Button disabled={!!busy} onClick={documentDialog.close}>关闭</Button>} onCancel={documentDialog.close}><ErrorBanner error={error}/>{resource&&<>{kind==='documents'?<Space style={{marginBottom:16}}><Status value={resource.status}/>{resource.file_id&&<Button onClick={()=>void act('download',()=>download(`/knowledge/files/${resource.file_id}/download`,resource.filename||'source'))}>下载原文件</Button>}</Space>:<><div className="toolbar"><Status value={resource.status}/><Button onClick={()=>void act('disable',async()=>{await send(`/knowledge/${kind}/${resource.id}/disable`);setResource(await request(`/knowledge/${kind}/${resource.id}`));})}>停用</Button><KnowledgeRemove kind="knowledge_dataset" id={resource.id} onRemoved={()=>removedDocument(resource.id)} onError={setError}/>{resource.file_id&&<Button onClick={()=>void act('download',()=>download(`/knowledge/files/${resource.file_id}/download`,resource.filename||'source'))}>下载原文件</Button>}</div></>}
  {kind==='documents'?<Tabs defaultActiveKey="content" items={[{key:'content',label:'内容',children:<><DocumentChunks onDirtyChange={value=>{documentDirty.current=value;}} key={resource.id} document={resource} ruleParsing={!!ruleFormats&&Object.hasOwn(ruleFormats,extension(resource.filename||resource.name||''))} versions={versions} onChanged={()=>detail('documents',resource.id)} onPublish={versionId=>act('document-publish',async()=>{await send(`/knowledge/documents/${resource.id}/publish`,{version_id:versionId});setVersions(await list(`/knowledge/documents/${resource.id}/versions`));await refreshPublished('documents',resource.id,base!.id);message.success('文档已发布，可以在“检索测试”中查找内容。');})}/></>},{key:'versions',label:'版本记录',children:<>
  <Table<Json> rowKey="id" dataSource={versions} scroll={{x:650}} columns={[{title:'版本',render:(_,v)=>v.version||v.version_number||versions.indexOf(v)+1},{title:'状态',dataIndex:'status',render:v=><Status value={v}/>},{title:'详情',render:(_,v)=><Collapse ghost items={[{key:v.id,label:'查看版本来源',children:<JsonView value={v}/>}]} />},{title:'操作',render:(_,v)=><Space><Button size="small" onClick={()=>void act('version',async()=>{const detail=await request(`/knowledge/versions/${v.id}`);setResource({...resource,...detail, id:resource.id});})}>预览版本</Button>{kind==='documents'&&<Button type="primary" size="small" disabled={!maintainResource} onClick={()=>void act('document-publish',async()=>{await send(`/knowledge/documents/${resource.id}/publish`,{version_id:v.id});setVersions(await list(`/knowledge/documents/${resource.id}/versions`));await refreshPublished('documents',resource.id,base!.id);message.success('文档版本已发布，可参与检索');})}>发布此版本</Button>}</Space>}]} /><Collapse items={[{key:'lineage',label:'技术来源记录',children:<JsonView value={resource.lineage||resource.source_refs||resource}/>}]} /></>},{key:'manage',label:'文件管理',children:<><Space wrap>{maintainResource&&<Button disabled={!!busy} onClick={()=>void act('disable',async()=>{await send(`/knowledge/${kind}/${resource.id}/disable`);setResource(await request(`/knowledge/${kind}/${resource.id}`));})}>停用文件</Button>}<KnowledgeRemove kind="knowledge_document" id={resource.id} onRemoved={()=>removedDocument(resource.id)} onError={setError}/></Space></>}]} />:<>{<><details><summary>查看列名和检查规则</summary><JsonView value={{schema_fields:resource.schema_fields,mapping:resource.mapping,quality_rules:resource.quality_rules}}/></details><div className="toolbar"><input type="file" disabled={!maintainResource} aria-label="上传数据批次" accept=".csv,.xlsx,.json" onChange={e=>setFile(e.target.files?.[0])}/><Input aria-label="Excel 工作表名称" placeholder="有多张表时，填写工作表名称" value={sheet} onChange={e=>setSheet(e.target.value)}/><Button type="primary" disabled={!maintainResource||!file} loading={busy==='batch'} onClick={()=>void act('batch',async()=>{const data=new FormData();data.append('file',file!);if(sheet)data.append('sheet_name',sheet);setBatch(await request(`/knowledge/datasets/${resource.id}/batches`,{method:'POST',body:data}));setFile(undefined);setCorrections([]);})}>上传并检查质量</Button></div>{(resource.batches||resource.batch_ids||[]).map((b:Json)=><Button key={b.id||b} onClick={()=>void act('batch-open',async()=>setBatch(await request(`/knowledge/batches/${b.id||b}`)))}>{b.filename||b.id||b}</Button>)}{batch&&<BatchQuality key={batch.id} busy={!!busy} readOnly={!maintainResource} batch={batch} resource={resource} corrections={corrections} setCorrections={setCorrections} onRevise={payload=>act('revise',async()=>{setBatch(await send(`/knowledge/batches/${batch.id}/revise`,payload));setCorrections([]);})} onPublish={()=>act('batch-publish',async()=>{await send(`/knowledge/batches/${batch.id}/publish`);setBatch(await request(`/knowledge/batches/${batch.id}`));setVersions(await list(`/knowledge/datasets/${resource.id}/versions`));await refreshPublished('datasets',resource.id,base!.id);message.success('通过质量检查的版本已发布');})}/>}</>}
  <Table<Json> rowKey="id" dataSource={versions} scroll={{x:650}} columns={[{title:'版本',render:(_,v)=>v.version||v.version_number||versions.indexOf(v)+1},{title:'状态',dataIndex:'status',render:v=><Status value={v}/>},{title:'详情',render:(_,v)=><Collapse ghost items={[{key:v.id,label:'查看版本来源',children:<JsonView value={v}/>}]} />},{title:'操作',render:(_,v)=><Space><Button size="small" onClick={()=>void act('version',async()=>{const detail=await request(`/knowledge/versions/${v.id}`);setResource({...resource,...detail, id:resource.id});})}>预览版本</Button></Space>}]} /><Collapse items={[{key:'lineage',label:'技术来源记录',children:<JsonView value={resource.lineage||resource.source_refs||resource}/>}]} /></>}</>}</Modal></>;
}
export function DatasetFields({metadata=false,requireFields=false}:{metadata?:boolean;requireFields?:boolean}={}){
 return <Form.List name="schema_fields" rules={[{validator:async(_,values:Json[]=[])=>{
   if(requireFields&&!values.length)throw Error('请至少添加一列。');
   if(values.length>100)throw Error('最多可以设置 100 列。');
   const names=values.map(field=>field?.name?.trim()).filter(Boolean);
   if(new Set(names).size!==names.length)throw Error('列名重复了，请给每列指定不同的名称。');
 }}]}>{(fields,{add,remove},meta)=><><h3>设置各列和检查规则</h3>
   <p className="hint">列名请和原表第一行保持一致。金额可选“小数”，如需保留编号开头的 0，请选“文本”。必填表示不允许留空，唯一表示这一列不能重复。</p>
   <Form.ErrorList errors={meta.errors}/>{fields.map(f=><div className="dataset-field-row" key={f.key}><Form.Item name={[f.name,'name']} rules={[{required:true,whitespace:true,max:64,message:'请输入不超过 64 字的列名'}]}><Input aria-label={`数据字段 ${f.name+1}`} placeholder="列名，如金额"/></Form.Item><Form.Item name={[f.name,'type']} initialValue="string"><Select style={{minWidth:110}} options={['string','integer','decimal','boolean','date'].map(value=>({value,label:({string:'文本',integer:'整数',decimal:'小数',boolean:'是/否',date:'日期'} as Json)[value]}))}/></Form.Item><Form.Item name={[f.name,'required']} valuePropName="checked"><Checkbox>必填</Checkbox></Form.Item><Form.Item name={[f.name,'unique']} valuePropName="checked"><Checkbox>唯一</Checkbox></Form.Item><Form.Item name={[f.name,'format']}><Select allowClear placeholder="格式规则" style={{minWidth:110}} options={[{value:'email',label:'邮箱'},{value:'iso_date',label:'日期'},{value:'code',label:'代码'}]}/></Form.Item>{metadata&&<><Form.Item name={[f.name,'meaning']}><Input placeholder="字段含义"/></Form.Item><Form.Item name={[f.name,'unit']}><Input placeholder="单位"/></Form.Item><Form.Item name={[f.name,'caliber']}><Input placeholder="统计口径"/></Form.Item><Form.Item name={[f.name,'dimension']} valuePropName="checked"><Checkbox>分组维度</Checkbox></Form.Item></>}<Button danger onClick={()=>remove(f.name)}>移除</Button></div>)}<Button onClick={()=>add({name:'',type:'string',required:false,unique:false})}>再添加一列</Button></>}</Form.List>;}
export function BatchQuality({batch,resource,corrections,setCorrections,onRevise,onPublish,metadata=false,readOnly=false,busy=false}:{busy?:boolean;batch:Json;resource:Json;corrections:Json[];setCorrections:(c:Json[])=>void;onRevise:(p:Json)=>Promise<void>;onPublish:()=>Promise<void>;metadata?:boolean;readOnly?:boolean}){
 const rows=workingPreview(batch);const columns=sourceColumns(batch);const targetColumns=(batch.schema_fields||resource.schema_fields||[]).map((f:Json)=>f.name);const [cleanField,setCleanField]=useState<string>();const [operation,setOperation]=useState('trim');const [ruleOpen,setRuleOpen]=useState(false);const [ruleForm]=Form.useForm();
 const [ruleError,setRuleError]=useState<string|FormattedError>('');

 return <fieldset disabled={readOnly} style={{border:0,padding:0,margin:0,minWidth:0}}><h3>本次数据检查结果</h3>
   <p role="status" className="hint">{batch.status==='published'?'这批数据已发布。可在数据表中查看或统计。':
     corrections.length?'已修改 '+corrections.length+' 个单元格。请先保存修订并重新检查。':
     batch.errors?.length?'请按下表的行号和列名更正问题，再保存修订。':readOnly?'请联系表负责人检查并发布。':'请核对列名、类型和下方预览。确认无误后点击“发布通过检查的批次”。'}</p>
   {Array.isArray(batch.schema_fields)&&!!batch.schema_fields.length&&<details>
     <summary>查看识别出的 {batch.schema_fields.length} 列</summary>
     <Space wrap>{batch.schema_fields.map((field:Json)=><Tag key={field.name}>{field.name} · {({string:'文本',decimal:'小数',integer:'整数',boolean:'是或否',date:'日期'} as Json)[field.type]||'其他'}</Tag>)}</Space>
   </details>}<div className="meta-row"><span>数据行：{batch.quality?.row_count}</span><span>有效行：{batch.quality?.valid_row_count}</span><span>错误：{batch.quality?.error_count}</span></div><Button onClick={()=>{setRuleError('');ruleForm.setFieldsValue({schema_fields:batch.schema_fields||resource.schema_fields,mapping:batch.mapping||resource.mapping,quality_rules:batch.quality_rules||resource.quality_rules});setRuleOpen(true);}}>调整字段、映射与质量规则</Button><Status value={batch.status}/><p className="hint">修正数据会另存为新批次，原文件会保留。</p>{!!batch.errors?.length&&<Table<Json> size="small" rowKey={(_,i)=>String(i)} dataSource={batch.errors||[]} columns={[{title:'行',dataIndex:'row'},{title:'字段',dataIndex:'field'},{title:'问题',render:(_,r)=>errorMessage({message:r.message,code:r.code})}]} />}<Table<Json> size="small" rowKey={(_,i)=>String(i)} dataSource={rows.slice(0,30)} scroll={{x:800}} columns={columns.map((column:string)=>({title:column,render:(_:unknown,row:Json,index:number)=><Input aria-label={`修订行${row.row} ${column}`} value={String(corrections.find(c=>c.row===row.row&&c.column===column)?.value??row.values[column]??'')} onChange={e=>setCorrections([...corrections.filter(c=>!(c.row===row.row&&c.column===column)),{row:row.row,column,value:e.target.value}])}/>}))}/><h3>修改数据</h3><p className="hint">可直接修改上表中的值。也可以选择一列，批量去掉多余空格或转换大小写。</p><Space wrap><Select aria-label="清洗字段" placeholder="选择清洗字段" value={cleanField} onChange={setCleanField} options={targetColumns.map((c:string)=>({value:c,label:c}))}/><Select value={operation} onChange={setOperation} options={[{value:'trim',label:'去除两端空格'},{value:'uppercase',label:'转为大写'},{value:'lowercase',label:'转为小写'}]}/><ErrorBanner error={ruleOpen?undefined:ruleError}/><Button disabled={busy||readOnly||(!cleanField&&!corrections.length)} onClick={()=>void onRevise({corrections,...(cleanField?{cleaning:[{field:cleanField,operation}]}:{})}).catch(error=>setRuleError(formatError(error)))}>保存修订并重新检查</Button><Button type="primary" disabled={busy||readOnly||batch.status==='published'||!!corrections.length||!!batch.errors?.length} onClick={()=>void onPublish()}>发布通过检查的批次</Button></Space><Collapse items={[{key:'mapped',label:'检查后的目标数据预览',children:<JsonView value={batch.preview}/>},{key:'lineage',label:'批次来源与检查详情',children:<JsonView value={batch}/>}]} /><Modal maskClosable={false} confirmLoading={busy} okText="保存并重新检查" okButtonProps={{disabled:readOnly}} title="调整字段与质量规则" width="min(1100px,calc(100vw - 20px))" open={ruleOpen} onCancel={()=>setRuleOpen(false)} onOk={async()=>{try{const values=await checkedFields(ruleForm);await onRevise({...values,corrections});setRuleOpen(false);}catch(e){setRuleError(formatError(e));}}}><ErrorBanner error={ruleError}/><Form disabled={readOnly} form={ruleForm} layout="vertical"><DatasetFields metadata={metadata}/><Form.Item name={['quality_rules','unique_rows']} valuePropName="checked"><Checkbox>整行重复检查</Checkbox></Form.Item><h3>来源列映射</h3><p className="hint">给每一列选择原表中对应的列。名称相同可以留空，修改会保存在新批次中。</p>{(batch.schema_fields||resource.schema_fields||[]).map((f:Json)=><Form.Item key={f.name} name={['mapping',f.name]} label={f.name}><Select allowClear placeholder="选择来源列，留空使用同名列" options={sourceColumns(batch).map(value=>({value,label:value}))}/></Form.Item>)}</Form></Modal></fieldset>;
}
