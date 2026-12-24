import type { Json } from '../api';
import { positionOf } from './adapter';
import type { NodeTrace, StudioEvent, WorkflowEdge, WorkflowNode } from './types';

const descriptions: Record<string, [string, string]> = {
  start: ['开始', '接收本次任务和提供的资料。'],
  input: ['接收输入', '整理你填写的内容，交给后续步骤。'],
  answer: ['给出回答', '把处理结果整理成可以直接阅读的回答。'],
  end: ['结束', '汇总处理结果，结束这次运行。'],
  output: ['返回结果', '把选定的内容作为这次运行的结果。'],
  if_else: ['判断条件', '检查条件是否满足，再选择下一条路线。'],
  condition: ['判断条件', '检查条件，决定下一步往哪里走。'],
  template: ['整理内容', '把已有信息填入预先设计的内容格式。'],
  assign: ['保存信息', '暂存这一步的值，供后面使用。'],
  aggregate: ['汇总结果', '把前面不同步骤的结果放到一起。'],
  list: ['整理清单', '按设定的规则处理清单中的项目。'],
  plugin: ['调用工具', '将处理请求交给已连接的工具。'],
  tool: ['调用工具', '将处理请求交给已连接的工具。'],
  http: ['连接服务', '向已配置的服务发送请求，读取它的答复。'],
  query: ['查询财务数据', '按条件从数据源中查找财务记录。'],
  calculate: ['计算指标', '根据查到的数据和设定的公式计算指标。'],
  chart: ['绘制图表', '把数据整理成可以查看的图表。'],
  report: ['生成报告', '把前面的分析整理成报告文件。'],
  document_generate: ['生成文件', '按要求把内容整理成可下载的文件。'],
  iteration: ['逐项处理', '对清单中的每一项分别执行同一组步骤。'],
  loop: ['重复处理', '按设定的条件重复执行一组步骤。'],
  llm: ['模型分析', '根据收到的内容和任务要求生成回答。'],
  agent: ['交给智能体', '由指定的智能体接手这部分任务。'],
  parameter_extractor: ['提取关键信息', '从内容中找出后面需要的信息。'],
  question_classifier: ['识别问题类型', '根据问题的内容，选择对应的处理路线。'],
  document_extractor: ['读取文件', '提取文件中的文字，供后续步骤使用。'],
  knowledge_retrieval: ['查找资料', '从允许使用的知识库中查找相关片段。'],
  database_query: ['查询数据表', '按条件从允许使用的数据表中读取记录。'],
  code: ['按规则处理', '按预先写好的规则处理收到的数据。'],
  human_approval: ['等待审核', '由指定人员确认是否继续处理。'],
  trigger: ['启动任务', '收到事件或到达设定时间后启动任务。'],
  trigger_text: ['接收文字', '读取发来的文字消息。'],
  trigger_image: ['接收图片', '读取发来的图片。'],
  trigger_audio: ['接收语音', '读取发来的语音。'],
  trigger_file: ['接收文件', '读取发来的文件。'],
  trigger_mixed: ['接收消息', '接收文字和随消息一起发送的附件。'],
  transform: ['整理数据', '把收到的数据转换成下一步需要的格式。'],
};
const states: Record<string, string> = {
  running: '进行中', started: '进行中', succeeded: '已完成', completed: '已完成',
  failed: '未完成', skipped: '已跳过', waiting_approval: '待审批', paused: '已暂停',
  cancelled: '已取消', interrupted: '已中断', outcome_unknown: '结果待确认',
  waiting: '等待执行', queued: '排队中', resuming: '继续处理中', pending: '未执行',
  unrecorded: '暂无记录', not_tested: '未参与测试',
};
export function stepState(value: string) {
  return Object.hasOwn(states, value) ? states[value] : '状态待确认';
}
// Legacy finance imports used machine IDs in place of captions. Recognize
// their complete signature, never a single ID on an unrelated workflow.
const finance: Record<string, [string,string]> = {
  start: ['trigger_mixed','接收融资资料'], attachment_manifest: ['list','整理附件清单'],
  cost: ['llm','分析融资成本'], obligations: ['llm','核对限制与义务'], join_reviews: ['aggregate','汇总两项审阅'],
  check_reviews: ['if_else','检查审阅是否完整'], review_report: ['llm','整理审阅报告'],
  answer: ['answer','返回审阅报告'], incomplete: ['answer','提示审阅未完成'],
};
export function stepName(node: WorkflowNode, all?: WorkflowNode[]) {
  const custom = [node.ui?.label, node.title, node.label, node.name].find(v => typeof v === 'string' && v.trim());
  const [kind, purpose] = Object.hasOwn(descriptions, node.type) ? descriptions[node.type] : ['处理步骤', '处理上一步提供的内容。'];
  const imported = all?.length === 9 && all.every(n => Object.hasOwn(finance, n.id) && finance[n.id][0] === n.type);
  const alias = imported && Object.hasOwn(finance, node.id) ? finance[node.id][1] : undefined;
  return {title: custom?.trim() || alias || kind, kind, purpose};
}

export type HistoryStep = ReturnType<typeof stepName> & {
  node: WorkflowNode; key: string; trace?: NodeTrace; state: string; order: number;
  rounds: number[]; sequence: number; error?: Json; position: {x: number; y: number};
};
// Old imports may have no coordinates. Keep the editor view as the default.
// A second, local-only view groups parallel steps and aligns their branches.
export function branchLayout({steps, links, positioned, hasGraph}: ReturnType<typeof historyGraph>) {
  if (!hasGraph || positioned === steps.length || steps.length < 3 || !links.length) return;
  const pending = new Map(steps.map(s => [s.node.id, 0]));
  const children = new Map(steps.map(s => [s.node.id, [] as string[]]));
  for (const {source, target} of links) {
    children.get(source)!.push(target);
    pending.set(target, pending.get(target)! + 1);
  }
  const layout = new Map<string, {x:number;y:number}>();
  let column = [...pending.keys()].filter(id => !pending.get(id));
  let x = 80;
  while (column.length) {
    const next: string[] = [];
    column.forEach((id, row) => {
      layout.set(id, {x, y:100 + (row - (column.length - 1) / 2) * 214});
      for (const target of children.get(id)!) {
        const left = pending.get(target)! - 1;
        pending.set(target, left);
        if (!left) next.push(target);
      }
    });
    column = next;
    x += 340;
  }
  return layout.size === steps.length ? layout : undefined;
}

export type Scope = { id: string; index: number };
export const watch = ['failed', 'outcome_unknown', 'interrupted', 'waiting_approval', 'paused'];
export function elapsed(trace?: NodeTrace) {
  if (!trace?.completed_at || !trace.started_at) return '';
  const ms = Date.parse(trace.completed_at) - Date.parse(trace.started_at);
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return '不到 1 秒';
  const sec = Math.floor(ms / 1000);
  return (sec >= 60 ? Math.floor(sec / 60) + ' 分 ' : '') + sec % 60 + ' 秒';
}

const statusByEvent: Record<string, string> = {
  'node.started': 'running', 'node.skipped': 'skipped', 'node.completed': 'succeeded',
  'node.failed': 'failed', 'approval.requested': 'waiting_approval', 'effect.unknown': 'outcome_unknown',
};
function usable(nodes: unknown): WorkflowNode[] {
  if (!Array.isArray(nodes)) return [];
  const seen = new Set<string>();
  return nodes.filter(n => {
    if (!n || typeof n.id !== 'string' || !n.id || seen.has(n.id)) return false;
    seen.add(n.id);
    return true;
  }).map(n => ({...n, config: n.config || {}}));
}

// Read only the workflow saved on this run. A newer editable draft may have
// different labels, edges or permissions even if its workflow ID is the same.
export function historyGraph(run: Json, events: StudioEvent[], items: NodeTrace[], scope: Scope[] = []) {
  const trace = new Map(items.map(t => [t.node_id, t]));
  const states = new Map<string, {state: string; seq: number; type?: string; error?: Json}>();
  const first = new Map<string, number>();
  for (const event of events) {
    if (!event.node_id || !Object.hasOwn(statusByEvent, event.type)) continue;
    const key = event.node_id;
    const seq = event.sequence;
    if (!first.has(key) || seq < first.get(key)!) first.set(key, seq);
    if ((states.get(key)?.seq ?? -1) > seq) continue;
    states.set(key, {state: statusByEvent[event.type], seq, type: event.data?.node_type, error: event.data?.error});
  }
  const ids = [...new Set([...first.keys(), ...trace.keys()])];
  const snapshot = run.workflow_snapshot;
  let body = snapshot, prefix = '';
  const trail: string[] = [];
  for (const part of scope) {
    const parent = usable(body?.nodes).find(n => n.id === part.id);
    if (!parent || !Array.isArray(parent.config.body?.nodes)) break;
    prefix += part.id + '[' + part.index + '].';
    body = parent.config.body;
    trail.push(stepName(parent).title + ' · 第 ' + (part.index + 1) + ' 轮');
  }
  let definitions = usable(body?.nodes);
  const hasGraph = definitions.length > 0;
  if (!hasGraph) {
    definitions = ids.map(id => ({id, type: trace.get(id)?.node_type || states.get(id)?.type || '', config: {}}));
  }
  const staticIds = new Set(definitions.map(n => n.id));
  const links: WorkflowEdge[] = (Array.isArray(body?.edges) ? body.edges : []).filter(
    (e: Json) => e && staticIds.has(e.source) && staticIds.has(e.target));
  const testing = run.execution_identity?.kind === 'node_test' ? run.execution_identity : undefined;
  let positioned = 0;
  const steps: HistoryStep[] = definitions.map((node, i) => {
    const key = prefix + node.id;
    const t = trace.get(key);
    const latest = states.get(key);
    const fresh = latest && (!t || latest.seq > (t.sequence ?? 0));
    const child = Array.isArray(node.config.body?.nodes);
    const rounds = new Set<number>();
    if (child) {
      for (const id of ids) {
        if (!id.startsWith(key + '[')) continue;
        const suffix = id.slice(key.length).match(/^\[(\d+)\]\./);
        if (suffix && Number.isSafeInteger(Number(suffix[1]))) rounds.add(Number(suffix[1]));
      }
    }
    const testId = testing?.scope_path?.[trail.length] ?? testing?.node_id;
    let state = (fresh ? latest.state : t?.status || latest?.state)
      || (testing && node.id !== testId ? 'not_tested' : ['running','queued','resuming'].includes(run.status) ? 'waiting' : 'unrecorded');
    const error = (fresh ? latest.error : t?.error || latest?.error) || (run.error?.details?.node_id === key ? run.error : undefined);
    if (error && ['outcome_unknown','failed','cancelled','paused','interrupted'].includes(run.status)) state = run.status;
    if (state === 'running' && ['failed','cancelled','interrupted','paused','outcome_unknown'].includes(run.status)) state = run.status;
    const pos = node.ui?.position || node.position || node.config.ui_position;
    if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) positioned++;
    return { node, key, ...stepName(node, definitions), position: positionOf(node, i), state, error, trace: fresh ? undefined : t,
      rounds: [...rounds].sort((a,b) => a-b), order: i + 1, sequence: first.get(key) ?? t?.sequence ?? Number.MAX_SAFE_INTEGER };
  });
  const ordered = [...steps].sort((a,b) => a.sequence - b.sequence || a.order - b.order);
  ordered.forEach((step, i) => { step.order = i + 1; });
  const attention = ordered.find(s => watch.includes(s.state));
  const focus = attention || ordered.find(s => s.state === 'running')
    || ordered.find(s => s.state === 'succeeded' || s.state === 'completed') || ordered[0];
  return { steps, ordered, links, focus, attention, trail, hasGraph, positioned };
}
