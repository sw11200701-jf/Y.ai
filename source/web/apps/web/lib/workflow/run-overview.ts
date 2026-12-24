import { orderedRunEvents } from './run-events';
import type { StudioEvent } from './types';

const phaseNames: Record<string, string> = {
  plan: '规划与补读', slice: '语义切片', audit: '切片审核', repair: '切片返修',
  merge: '跨组归并', candidates: '关系候选', relation: '关系审核', finalaudit: '最终审核',
};

const eventStates: Record<string, string> = {
  'node.started': 'running', 'node.completed': 'succeeded', 'node.skipped': 'skipped', 'node.failed': 'failed',
  'approval.requested': 'waiting_approval', 'approval.expired': 'failed', 'effect.unknown': 'outcome_unknown',
  'execution.step_started': 'running', 'execution.step_completed': 'succeeded', 'execution.step_failed': 'failed',
};

export const nodeStatusLabels: Record<string, string> = {
  succeeded: '完成', failed: '失败', running: '执行中', waiting_approval: '待审批',
  skipped: '跳过', outcome_unknown: '结果待核查', unfinished: '未完成',
};

const priority: Record<string, number> = {
  outcome_unknown: 6, failed: 5, waiting_approval: 4, running: 3, unfinished: 2, succeeded: 1, skipped: 0,
};

function semanticPhase(id: string) {
  if (id.includes(':finalize')) return '保存草稿';
  if (id.includes(':summary_')) return '整文归纳';
  if (id.includes(':format:')) return '格式纠正';
  const stage = id.split(':').find(part => Object.hasOwn(phaseNames, part));
  return stage ? phaseNames[stage] : '原文分批处理';
}

type NodeUpdate = { event: StudioEvent; status: string };
export type RunNodeGroup = { id: string; name: string; status: string; count: number; latest: NodeUpdate };

export function runOverview(events: StudioEvent[], nodes: { id: string; label?: string; name?: string }[], runId: string, terminal: boolean) {
  const known = new Map(nodes.filter(node => typeof node.id === 'string' && node.id).map(node => [node.id, node.label || node.name || node.id]));
  const roots = [...known.keys()].sort((a, b) => b.length - a.length);
  const updates = new Map<string, NodeUpdate>();
  const cleanEvents = orderedRunEvents(events, runId);
  for (const event of cleanEvents) {
    const { node_id: id, type } = event;
    if (!id || !Object.hasOwn(eventStates, type)) continue;
    if (type.startsWith('execution.') && type !== 'execution.step_failed' && !id.startsWith('semantic:')) continue;
    const status = eventStates[type];
    updates.set(id, { event, status: terminal && (status === 'running' || status === 'waiting_approval') ? 'unfinished' : status });
  }
  const grouped = new Map<string, RunNodeGroup>();
  for (const [id, update] of updates) {
    const phase = id.startsWith('semantic:') ? semanticPhase(id) : undefined;
    const root = roots.find(parent => parent === id || ['.', '[', ':'].some(separator => id.startsWith(parent + separator)));
    const key = phase ? `semantic-phase:${phase}` : root || id;
    const group = grouped.get(key);
    if (!group) {
      grouped.set(key, { id: key, name: phase || known.get(key) || id, status: update.status, count: 1, latest: update });
      continue;
    }
    group.count++;
    const rank = priority[update.status] - priority[group.status];
    if (rank > 0 || (rank === 0 && update.event.sequence > group.latest.event.sequence)) {
      group.status = update.status;
      group.latest = update;
    }
  }
  const groups = [...grouped.values()];
  const attention = groups.filter(group => priority[group.status] >= priority.running)
    .sort((left, right) => priority[right.status] - priority[left.status] || right.latest.event.sequence - left.latest.event.sequence);
  const counts = groups.reduce<Record<string, number>>((totals, group) => {
    totals[group.status] = (totals[group.status] || 0) + 1;
    return totals;
  }, {});
  return { groups, attention, counts };
}
