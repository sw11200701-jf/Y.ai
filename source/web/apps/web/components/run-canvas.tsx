'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type ReactFlowInstance, type Node, type NodeProps, type NodeChange } from '@xyflow/react';
import { Button, Select } from 'antd';
import { request, type Json } from '@/lib/api';
import type { NodeTrace, RunTracePage } from '@/lib/workflow/types';
import { publicReasoningDisplay } from '@/lib/workflow/public-reasoning';
import styles from './run-canvas.module.css';

const names:Record<string,string>={start:'开始',answer:'回答',output:'输出',llm:'大语言模型',agent:'智能体',condition:'条件分支',branch:'条件分支',tool:'工具调用',query:'查询',calculate:'计算',iteration:'列表迭代',loop:'循环',parameter_extractor:'参数提取',question_classifier:'问题分类',knowledge_retrieval:'知识检索',variable_aggregator:'变量聚合',template:'模板转换',trigger_text:'文本消息'};
const states:Record<string,string>={succeeded:'已完成',completed:'已完成',failed:'失败',running:'运行中',skipped:'已跳过',waiting_approval:'待审批',cancelled:'已取消',outcome_unknown:'待核查',pending:'未执行'};
const nameOf=(n:Json)=>n.ui?.label||n.label||n.name||names[n.type]||n.type||n.id;
const present=(v:unknown)=>v!=null && (typeof v!=='object'||Object.keys(v).length>0);
function describe(value:unknown):string{
  if(!present(value))return '暂无记录';
  if(typeof value!=='object')return String(value);
  const obj=value as Json;
  const main=obj.prompt||obj.text||obj.message?.text||obj.result?.text||obj.values?.text||obj.values?.result?.text;
  return typeof main==='string'?main:Object.keys(obj).join('、');
}
function thought(t?:NodeTrace){
  if(!t?.reasoning)return '无公开思考摘要';
  const view=publicReasoningDisplay(t.reasoning);
  return view.text || (view.status==='unreported'?'无公开摘要':view.statusLabel);
}
type Card=Node<{label:string; state:string; trace?:NodeTrace; active:boolean},'receipt'>;
function Receipt({data}:NodeProps<Card>){
  return <div className={styles.node} data-active={data.active} data-state={data.state}>
    <Handle type="target" position={Position.Top}/>
    <header><strong>{data.label}</strong><span>{states[data.state]||data.state}</span></header>
    <div><b>输入</b><span>{describe(data.trace?.inputs)}</span></div>
    <div><b>思考</b><span>{thought(data.trace)}</span></div>
    <div><b>输出</b><span>{describe(data.trace?.outputs)}</span></div>
    <Handle type="source" position={Position.Bottom}/>
  </div>;
}
const nodeTypes={receipt:Receipt};
const fit={padding:.16,maxZoom:1.1,minZoom:.45};
function layout(nodes:Json[],edges:Json[]){
  const incoming=new Map<string,number>(),children=new Map<string,string[]>(),depth=new Map<string,number>();
  for(const n of nodes){incoming.set(n.id,0);children.set(n.id,[]);}
  for(const e of edges){
    if(!incoming.has(e.target)||!children.has(e.source))continue;
    children.get(e.source)!.push(e.target);
    incoming.set(e.target,incoming.get(e.target)!+1);
  }
  const queue=nodes.filter(n=>!incoming.get(n.id)).map(n=>n.id);
  for(const id of queue){
    for(const next of children.get(id)||[]){
      depth.set(next,Math.max(depth.get(next)||0,(depth.get(id)||0)+1));
      incoming.set(next,incoming.get(next)!-1);
      if(!incoming.get(next))queue.push(next);
    }
  }
  const rows=new Map<number,Json[]>();
  for(const n of nodes){
    const y=depth.get(n.id)||0;
    if(!rows.has(y))rows.set(y,[]);
    rows.get(y)!.push(n);
  }
  return [...rows].flatMap(([y,row])=>row.map((node,i)=>({node,position:{x:(i-(row.length-1)/2)*316,y:y*220}})));
}
function Payload({value}:{value:unknown}){
  if(!present(value))return <p>未记录</p>;
  if(typeof value!=='object')return <pre>{String(value)}</pre>;
  const title=describe(value);
  return <><p>{title}</p><details><summary>展开完整字段</summary><pre>{JSON.stringify(value,null,2)}</pre></details></>;
}

export default function RunCanvas({run,events}:{run:Json;events:Json[]}){
  const [items,setItems]=useState<NodeTrace[]>([]);
  const [issue,setIssue]=useState(false);
  const [retry,setRetry]=useState(0);
  const [flow,setFlow]=useState<ReactFlowInstance<Card>>();
  const [picked,pick]=useState('');
  // Trace and event requests complete independently. Retain React Flow's
  // measurements across both responses, including an unchanged-size card.
  const [sizes,setSizes]=useState(new Map<string,{width:number;height:number}>());
  const measure=useCallback((changes:NodeChange<Card>[])=>{
    setSizes(previous=>{
      let next=previous;
      for(const change of changes){
        if(change.type!=='dimensions'||!change.dimensions)continue;
        const {width,height}=change.dimensions;
        const old=previous.get(change.id);
        if(!width||!height||(old?.width===width&&old.height===height))continue;
        if(next===previous)next=new Map(previous);
        next.set(change.id,{width,height});
      }
      return next;
    });
  },[]);
  const snapshot=run.workflow_snapshot;
  const last=events.at(-1)?.sequence;
  useEffect(()=>{
    const controller=new AbortController();
    setIssue(false);
    async function read(){
      const result=new Map<string,NodeTrace>();
      let after=0;
      for(let i=0;i<256;i++){
        const page=await request<RunTracePage>('/runs/'+encodeURIComponent(run.id)+'/trace?after='+after+'&limit=50',{signal:controller.signal});
        if(controller.signal.aborted)return;
        if(page.run_id!==run.id||!Array.isArray(page.items))throw Error();
        page.items.forEach(t=>result.set(t.node_id,t));
        if(!page.has_more){setItems([...result.values()]);return;}
        if(!Number.isSafeInteger(page.last_sequence)||page.last_sequence<=after)throw Error();
        after=page.last_sequence;
      }
      throw Error();
    }
    if(!run.metadata_only)void read().catch(()=>{if(!controller.signal.aborted){setItems([]);setIssue(true);}});
    return ()=>controller.abort();
  },[run.id,run.status,last,retry,run.metadata_only]);
  const graph=useMemo(()=>{
    const traces=new Map(items.map(t=>[t.node_id,t]));
    const definitions:Json[]=Array.isArray(snapshot?.nodes)?snapshot.nodes.filter((n:Json)=>n?.id):[];
    const all=new Map(definitions.map(n=>[n.id,n]));
    const status=new Map<string,string>();
    for(const event of events){
      if(!event.node_id||!event.type?.startsWith('node.'))continue;
      status.set(event.node_id,event.status||event.type.slice(5));
      if(!all.has(event.node_id))all.set(event.node_id,{id:event.node_id,type:event.data?.node_type});
    }
    for(const t of items)if(!all.has(t.node_id))all.set(t.node_id,{id:t.node_id,type:t.node_type});
    const links:Json[]=Array.isArray(snapshot?.edges)?snapshot.edges.filter((e:Json)=>all.has(e?.source)&&all.has(e?.target)):[];
    const edges=links.map((e,i)=>({id:String(i),source:e.source,target:e.target,type:'smoothstep',label:e.source_port!=='default'?e.source_port:undefined,style:{stroke:'#7797c4',strokeWidth:1.6},markerEnd:{type:MarkerType.ArrowClosed,color:'#7797c4'}}));
    const nodes:Card[]=layout([...all.values()],links).map(({node,position})=>{
      const recorded=traces.get(node.id);
      const trace=recorded && node.type==='start' && !present(recorded.inputs) && run.request?.prompt
        ? {...recorded,inputs:{prompt:run.request.prompt}} : recorded;
      return {id:node.id,position,type:'receipt',data:{label:nameOf(node),trace,state:trace?.status||status.get(node.id)||'pending',active:false}};
    });
    return {nodes,edges};
  },[snapshot,events,items,run.request?.prompt]);
  const selected=graph.nodes.find(n=>n.id===picked)||graph.nodes.find(n=>['failed','running','outcome_unknown'].includes(n.data.state))||graph.nodes.find(n=>n.data.trace?.reasoning?.available)||graph.nodes[0];
  const cards=useMemo(()=>graph.nodes.map(node=>({
    ...node,initialWidth:270,initialHeight:150,measured:sizes.get(node.id),
    data:{...node.data,active:node.id===selected?.id},
  })),[graph.nodes,selected?.id,sizes]);
  if(run.metadata_only)return null;
  const trace=selected?.data.trace;
  const reason=trace?.reasoning?publicReasoningDisplay(trace.reasoning):undefined;
  return <section className={styles.panel} aria-label="运行画布">
    <div className={styles.heading}><h2>{run.source_asset?.kind==='agent'||run.request?.agent_id||run.request?.draft_agent_id?'智能体':'工作流'}运行画布</h2>
      {selected&&<Select aria-label="选择运行节点" value={selected.id} onChange={id=>{pick(id);void flow?.fitView({nodes:[{id}],maxZoom:1.05,duration:180});}} options={graph.nodes.map(n=>({value:n.id,label:n.data.label+' · '+(states[n.data.state]||n.data.state)}))}/>}
    </div>
    {issue&&<p role="alert">暂时无法读取节点详情，请确认查看权限或稍后重试。<Button type="link" onClick={()=>setRetry(x=>x+1)}>重试</Button></p>}
    {!selected?<p>本次运行没有可展示的节点记录。</p>:
    <div className={styles.grid}>
      <div className={styles.graph}>
        <ReactFlow<Card> onInit={setFlow} nodes={cards} onNodesChange={measure}
          edges={graph.edges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} edgesFocusable={false}
          onNodeClick={(_,node)=>pick(node.id)} onSelectionChange={({nodes})=>{if(nodes[0])pick(nodes[0].id);}}
          fitView fitViewOptions={fit} minZoom={.08} maxZoom={2} onlyRenderVisibleElements={false}>
          <Background color="#ccdaed" gap={18}/><Controls showInteractive={false} fitViewOptions={fit}/>
        </ReactFlow>
      </div>
      <article key={selected.id} className={styles.inspector}>
        <h3>{selected.data.label}</h3><small>{selected.id} · {states[selected.data.state]||selected.data.state}</small>
        {trace?.error&&<p role="alert">{trace.error.message||trace.error.code}</p>}
        <h4>输入</h4><Payload value={trace?.inputs}/>
        <h4>思考 · 公开摘要</h4><p>{reason?.text||(reason&&reason.status!=='unreported'?reason.message:'该节点没有公开的思考摘要。')}</p>
        {reason?.status==='truncated'&&<small>摘要已截断</small>}
        <h4>输出</h4><Payload value={trace?.outputs}/>
      </article>
    </div>}
  </section>;
}
