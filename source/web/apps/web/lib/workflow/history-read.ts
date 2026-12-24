import type { NodeTrace, RunEventPage, RunTracePage, StudioEvent } from './types';

type Reader<T> = (url: string, options: { signal: AbortSignal }) => Promise<T>;
export type EventOverview = { id: string; cursor: number; items: StudioEvent[] };
export async function readOverview(read: Reader<RunEventPage>, id: string, signal: AbortSignal, previous?: EventOverview, compact = true): Promise<EventOverview> {
  const prior = previous?.id === id ? previous : undefined;
  const items = prior?.items.slice() ?? [];
  let cursor = prior?.cursor ?? 0;
  while (true) {
    const page = await read('/runs/' + encodeURIComponent(id) + '/events?' + (compact ? 'overview=true&' : '') + 'after=' + cursor + '&limit=200', {signal});
    signal.throwIfAborted();
    if (!Array.isArray(page.items) || page.items.some(item => !item || (item.run_id && item.run_id !== id))) {
      throw Error('步骤记录和本次运行不一致，请刷新记录。');
    }
    items.push(...page.items);
    const next = page.last_sequence ?? page.items.at(-1)?.sequence ?? cursor;
    if (!Number.isSafeInteger(next) || next < cursor || (page.has_more && next === cursor)) throw Error('步骤记录没有读完，请刷新记录。');
    if (!page.has_more) return prior && next === prior.cursor ? prior : {id,cursor:next,items};
    cursor = next;
  }
}

export async function readSteps(read: Reader<RunTracePage>, id: string, signal: AbortSignal) {
  const result = new Map<string,NodeTrace>();
  let after = 0;
  do {
    const page = await read('/runs/' + encodeURIComponent(id) + '/trace?after=' + after + '&limit=50',{signal});
    signal.throwIfAborted();
    if (page.run_id !== id || !Array.isArray(page.items)) throw Error('步骤记录和本次运行不一致，请刷新记录。');
    for (const t of page.items) {
      if (!t || typeof t.node_id !== 'string') throw Error('步骤记录不完整，请刷新记录。');
      const before = result.get(t.node_id);
      if (!before || (before.sequence ?? 0) <= (t.sequence ?? 0)) result.set(t.node_id,t);
    }
    if (!page.has_more) return [...result.values()];
    if (!Number.isSafeInteger(page.last_sequence) || page.last_sequence <= after) throw Error('步骤记录没有读完，请刷新记录。');
    after = page.last_sequence;
  } while (true);
}
