'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Background, Controls, MiniMap, ReactFlow, type Edge, type NodeChange, type ReactFlowInstance } from '@xyflow/react';
import { Button, Select, Tooltip } from 'antd';
import { AimOutlined, NodeIndexOutlined, LeftOutlined, ExpandOutlined, ProfileOutlined } from '@ant-design/icons';
import { request, type Json } from '@/lib/api';
import { edgeKey, outputPorts } from '@/lib/workflow/adapter';
import type { NodeDefinition, NodeTrace, StudioEvent } from '@/lib/workflow/types';
import { branchLayout, historyGraph, elapsed, stepState, type Scope } from '@/lib/workflow/history-graph';
import { readSteps } from '@/lib/workflow/history-read';
import registry from '../../../contracts/node-registry.json';
import { StudioNode, type FlowNode } from './workflow-studio/studio-node';
import { CanvasViewport, canvasFitOptions } from './workflow-studio/canvas-viewport';
import studio from './workflow-studio/studio.module.css';
import RunStep, { branchName } from './run-step';
import styles from './run-canvas.module.css';

const nodeTypes = {studio: StudioNode};
const catalog = new Map((registry.items as unknown as NodeDefinition[]).map(n => [n.type,n]));
const titles = {
  'controls.ariaLabel':'画布视图控制', 'controls.zoomIn.ariaLabel':'放大', 'controls.zoomOut.ariaLabel':'缩小',
  'controls.fitView.ariaLabel':'适应视图', 'minimap.ariaLabel':'画布缩略图',
};

function useSteps(run: Json, cursor: number, refresh: number) {
  const [items, setItems] = useState<NodeTrace[]>([]);
  const [issue, setIssue] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (run.metadata_only) return;
    const controller = new AbortController();
    setLoading(true);
    setIssue(false);
    void readSteps(request, run.id, controller.signal).then(next => {
      if (!controller.signal.aborted) setItems(next);
    }).catch(() => {
      if (!controller.signal.aborted) { setItems([]); setIssue(true); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [run.id,run.status,run.metadata_only,cursor,refresh,retry]);
  return {items, issue, loading, retry: () => setRetry(n => n + 1)};
}

export default function RunCanvas({run, events, refresh}: {run: Json; events: StudioEvent[]; refresh: number}) {
  const {items, issue, loading, retry} = useSteps(run, run.last_sequence || events.at(-1)?.sequence || 0, refresh);
  const [scope, setScope] = useState<Scope[]>([]);
  const [picked, pick] = useState('');
  const [open, setOpen] = useState(true);
  const canvas = useRef<HTMLDivElement>(null);
  const flow = useRef<ReactFlowInstance<FlowNode,Edge> | null>(null);
  const graph = useMemo(() => historyGraph(run, events, items, scope), [run, events, items, scope]);
  const [arranged, setArranged] = useState(false);
  const layout = useMemo(() => branchLayout(graph), [graph]);
  const temporary = arranged ? layout : undefined;
  const selected = graph.steps.find(step => step.node.id === picked) || graph.focus;
  const [sizes, setSizes] = useState(new Map<string,{width:number;height:number}>());
  const measure = useCallback((changes: NodeChange<FlowNode>[]) => {
    setSizes(previous => {
      let next = previous;
      for (const change of changes) {
        if (change.type !== 'dimensions' || !change.dimensions) continue;
        const {width, height} = change.dimensions;
        const old = previous.get(change.id);
        if (!width || !height || (old?.width === width && old?.height === height)) continue;
        if (next === previous) next = new Map(previous);
        next.set(change.id, {width,height});
      }
      return next;
    });
  }, []);
  const nodes: FlowNode[] = useMemo(() => graph.steps.map(step => {
    const {node,position,state,title,kind,order} = step;
    const definition = catalog.get(node.type);
    const ports = new Set(outputPorts(node, definition));
    for (const edge of graph.links) if (edge.source === node.id) ports.add(edge.source_port || 'default');
    const time = elapsed(step.trace);
    return {id:node.id, type:'studio', position:temporary?.get(node.id) || position, selected:node.id === selected?.node.id,
      measured:sizes.get(node.id), ariaLabel:order + '. ' + title + '，' + stepState(state),
      data:{node, definition, ports:[...ports], runStatus:state,
        history:{title, subtitle:kind !== title ? kind : '第 ' + order + ' 步',
          caption:kind !== title ? '第 ' + order + ' 步' : time, status:stepState(state)}}};
  }), [graph,selected,sizes,temporary]);
  const edges: Edge[] = useMemo(() => graph.links.map(e => {
    const source = graph.steps.find(s => s.node.id === e.source);
    const target = graph.steps.find(s => s.node.id === e.target);
    const port = e.source_port || 'default';
    const choice = source?.trace?.technical?.selected_port;
    const bypassed = target?.state === 'skipped' || source?.state === 'skipped' || (typeof choice === 'string' && choice !== port);
    return {id:edgeKey(e), source:e.source, target:e.target, sourceHandle:port, targetHandle:e.target_port || 'default',
      label:source && port !== 'default' ? branchName(source,port) : undefined,
      style:{stroke:bypassed ? '#b1becd' : 'var(--primary, #718ba9)',strokeWidth:1.7,strokeDasharray:bypassed ? '5 5' : undefined}};
  }), [graph]);
  const fit = () => {
    const el = canvas.current;
    if (el) void flow.current?.fitView(canvasFitOptions(el.clientWidth, el.clientHeight));
  };
  const choose = (id:string, center = true) => {
    pick(id);
    setOpen(true);
    if (!center && open && (flow.current?.getZoom() || 1) >= .57) return;
    requestAnimationFrame(() => {
      const step = graph.steps.find(s => s.node.id === id);
      if (!step) return;
      const {x,y} = temporary?.get(id) || step.position;
      const size = sizes.get(id);
      void flow.current?.setCenter(x + (size?.width || 215) / 2, y + (size?.height || 110) / 2,
        {zoom:Math.max(1, flow.current.getZoom()), duration:150});
    });
  };
  const changeScope = (path:Scope[], id = '') => {
    pick(id); setOpen(true); setArranged(false); setScope(path); setSizes(new Map());
  };
  if (run.metadata_only) return null;
  const notice = graph.hasGraph ? graph.positioned === graph.steps.length ? '按运行时保存的位置展示'
    : graph.positioned ? '未保存位置的步骤使用编辑器默认位置' : '未保存位置，按编辑器默认布局展示' : '这次没有保存画布，按执行顺序展示';
  const completed = graph.steps.filter(s => ['succeeded','completed'].includes(s.state)).length;
  const skipped = graph.steps.filter(s => s.state === 'skipped').length;
  return <section className={styles.panel} aria-label="运行画布">
    <div className={styles.toolbar}>
      <div className={styles.breadcrumb}>
        {scope.length > 0 ? <Button size="small" type="text" icon={<LeftOutlined/>}
          onClick={() => changeScope(scope.slice(0,-1),scope.at(-1)?.id)}>返回上层</Button> : <NodeIndexOutlined/>}
        <strong>{graph.trail.at(-1) || (graph.hasGraph ? '共 ' + graph.steps.length + ' 步' : '执行步骤')}</strong>
        {graph.steps.length > 0 && <span>{completed} 步完成{skipped ? '，' + skipped + ' 步跳过' : ''}</span>}
      </div>
      <div className={styles.tools}>
        {graph.attention && <Button size="small" type="link" onClick={() => choose(graph.attention!.node.id)}>
          {graph.attention.state === 'waiting_approval' ? '定位审批步骤' : '定位问题'}</Button>}
        {selected && <Select aria-label="选择运行节点" value={selected.node.id} showSearch optionFilterProp="label"
          className={styles.choose} onChange={id=>choose(id)} options={graph.ordered.map(s=>({
            value:s.node.id,label:s.order + '. ' + s.title + ' · ' + stepState(s.state)
          }))}/>}
        {selected && graph.hasGraph && <>
          <Tooltip title="看清选中的步骤"><Button icon={<AimOutlined/>} aria-label="定位当前步骤" onClick={() => choose(selected.node.id)}/></Tooltip>
          <Button aria-label="看全图" icon={<ExpandOutlined aria-hidden/>} onClick={fit}>看全图</Button>
        </>}
        {!open && selected && <Button icon={<ProfileOutlined/>} onClick={()=>choose(selected.node.id)}>步骤详情</Button>}
      </div>
    </div>
    {issue && <div className={styles.warning} role="alert">暂时无法读取每一步的内容，已保留能查看的记录。
      <Button size="small" type="link" onClick={retry}>重新读取</Button></div>}
    {!selected ? <div className={styles.empty} role="status">{loading ? '正在读取步骤…' : '这次运行没有留下可以查看的步骤。'}</div> :
      <div className={styles.grid} data-open={open}>
        {graph.hasGraph ? <div className={studio.canvas+' '+styles.graph} ref={canvas}>
          <ReactFlow<FlowNode, Edge> key={JSON.stringify([scope,!!temporary])} onInit={instance => {flow.current = instance;}}
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={measure}
            nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} edgesReconnectable={false}
            deleteKeyCode={null} multiSelectionKeyCode={null} selectionKeyCode={null}
            onNodeClick={(_, node) => choose(node.id, false)}
            onKeyDownCapture={event => {
              const el = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node');
              if (el?.dataset.id && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault(); event.stopPropagation(); choose(el.dataset.id);
              }
            }}
            minZoom={0.01} maxZoom={2} fitView fitViewOptions={{padding:.2,maxZoom:1}}
            ariaLabelConfig={titles} attributionPosition="bottom-right">
            <CanvasViewport container={canvas} session={scope.length}/>
            <Background gap={24} color="color-mix(in srgb, var(--text-muted, #717d8e) 22%, transparent)"/>
            <MiniMap pannable zoomable style={{width:130,height:90}} nodeColor={node => node.selected ? '#426299' : '#95a8bf'}/>
            <Controls position="top-left" showInteractive={false} onFitView={fit}/>
          </ReactFlow>
          <div className={styles.legend}>
            <span>只读 · {temporary ? '临时按流程排列' : notice}</span>
            {layout && <Button size="small" type="link" onClick={() => setArranged(!temporary)}>
              {temporary ? '恢复默认布局' : '按流程排列'}
            </Button>}
          </div>
        </div> : <div className={styles.fallback}>
          <p>{notice}</p>
          {graph.ordered.map(step => <button key={step.key} aria-pressed={selected.key === step.key}
            onClick={() => choose(step.node.id,false)}>{step.order}. {step.title}　{stepState(step.state)}</button>)}
        </div>}
        {open && <RunStep step={selected} run={run} steps={graph.ordered} select={choose} loading={loading}
          nextSteps={graph.steps.filter(s => graph.links.some(e => e.source === selected.node.id && e.target === s.node.id
            && e.source_port === selected.trace?.technical?.selected_port && !!e.source_port && e.source_port !== 'default'))}
          unavailable={issue} close={() => setOpen(false)} enter={index => changeScope([...scope,{id:selected.node.id,index}])}/>}
      </div>}
  </section>;
}
