import { fieldLabel } from './labels';

const words: Record<string, string> = {
  text: '文字内容', prompt: '任务要求', message: '消息', query: '查询条件', inputs: '填写的内容', outputs: '处理结果',
  answer: '回答', content: '内容', result: '结果', value: '数值', values: '内容', data: '数据', parameters: '提取的信息',
  structured_output: '整理后的信息', summary: '摘要', question: '问题', questions: '需要确认的问题', recommendation: '建议',
  reminders: '提醒', advice: '本项建议', dimension: '比较项目', cells: '各方案情况', rows: '明细', columns: '列', raw: '原文',
  condition: '判断条件', matched: '符合条件', selected_port: '选择的路线', class_id: '分类', selected: '选择结果',
  items: '清单', item: '项目', list: '清单', name: '名称', status: '状态', reason: '原因', title: '标题', description: '说明',
  hits: '相关资料', matches: '匹配内容', retrieval: '查到的资料', chunk: '相关片段', excerpt: '原文摘录', snippet: '内容节选',
  source: '来源', document: '文件', documents: '资料', file_name: '文件名', filename: '文件名', document_name: '资料名称',
  page: '页码', page_number: '页码', score: '相关程度', count: '数量', total: '总计', total_count: '总条数',
  row_count: '记录数', records: '记录', facts: '查到的数据', period: '期间', date: '日期', year: '年度', month: '月份',
  start_date: '开始日期', end_date: '结束日期', due_date: '到期日', balance: '余额', principal: '本金', amount: '金额',
  task: '任务', objective: '本次目标', interest: '利息', rate: '利率', cost: '成本', fee: '费用', savings: '节省金额',
  risk: '风险', risks: '风险提示', risk_level: '风险程度', warnings: '注意事项', action: '处理建议', deadline: '截止时间',
  notes: '备注', note: '备注', label: '名称', team: '部门', kind: '类型', type: '类型', category: '类别', company: '公司', department: '部门',
  approved: '审批通过', decision: '审批意见', state: '当前情况', error: '遇到的问题', unavailable_reason: '无法查看的原因',
  message_text: '消息内容', context: '参考信息', attachments: '附件', true: '条件成立', false: '条件不成立',
  input: '提供的内容', output: '输出内容', left: '比较项', right: '参考值', operator: '比较方式', completion_truncated: '内容被截断',
};
const terms: Record<string, string> = {
  compare: '方案比选', contract_diff: '合同对照', optimize: '融资成本优化', alerts: '风险预警', refinance: '债务置换',
  succeeded: '已完成', failed: '未完成', skipped: '已跳过', running: '处理中', pending: '等待处理', cancelled: '已取消',
  outcome_unknown: '结果待确认', waiting_approval: '等待审批', rejected: '已驳回', approved: '已通过',
  approve: '同意', reject: '不同意', text: '文字', file: '文件', mixed: '图文与附件', audio: '语音', image: '图片',
  high: '高', medium: '中', low: '低', eq: '等于', ne: '不等于', gt: '大于', gte: '大于或等于', lt: '小于', lte: '小于或等于',
};
const isPrivate = (key: string) =>
  /^(?:password(?:hash)?|apikey|authorization|cookie|cookies|setcookie|token|accesstoken|refreshtoken|sessionid|secret(?:ref)?|credential(?:s|ref)?|privatekey|path|filepath|traceback|stack|reasoning(?:content|details)?|thinking|chainofthought|rawresponse|rawrequest|systemprompt|sealedtoolturns|toolturns)$/i.test(key.replace(/[^a-zA-Z]/g, ''));
const technical = /(?:^|_)(?:id|ids|ref|refs|sha256|token|tokens|hash|digest|uuid|schema|metadata|version|usage|sequence|execution_key|finish_reason|model_config|request_id|source_refs|contract|index|mode|original_bytes)$/i;

// Only called on authorized API projections. Raw reasoning is never used as
// a substitute for the public summary, even inside a model's JSON answer.
export function cleanValue(value: unknown, depth = 0): unknown {
  if (depth > 24) return '层级过多，已收起';
  if (typeof value === 'string') {
    const text = value.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
    if (/^(?:\{[\s\S]*\}|\[[\s\S]*\])$/.test(text) && text.length <= 1024 * 1024) {
      try { return cleanValue(JSON.parse(text), depth + 1); } catch { /* plain text */ }
    }
    if (/"(?:reasoning_content|chain_of_thought|sealed_tool_turns|api_key|authorization|password)"\s*:/i.test(value)) return '包含受保护的内容，已隐藏。';
    return value;
  }
  if (Array.isArray(value)) return value.map(v => cleanValue(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !isPrivate(key)).map(([key,v]) => [key, cleanValue(v, depth + 1)]));
  }
  return value;
}

export function present(value: unknown) {
  if (typeof value === 'string') return !!value.trim();
  return value != null && (typeof value !== 'object' || Object.keys(value).length > 0);
}

export function entries(value: Record<string,unknown>) {
  const rows = Object.entries(value).filter(([k,v]) => {
    if ((!present(v) && !Array.isArray(v)) || (technical.test(k) && k !== 'class_id')) return false;
    if (k === 'presentation' && present(value.values)) return false;
    if (k === 'text' && present(value.structured_output)) return JSON.stringify(v) !== JSON.stringify(value.structured_output);
    if (k === 'completion_truncated' && v === false) return false;
    return true;
  });
  return rows;
}

// A terminal output often contains the same fields in a second display
// envelope. Keep the data visible once, without hiding any extra fields.
export function sameContent(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  return Object.keys(left).length === Object.keys(right).length && Object.entries(left).every(
    ([key,v]) => Object.hasOwn(right,key) && sameContent(v, (right as Record<string,unknown>)[key]));
}
export function remainingFields(outputs: Record<string,unknown> | undefined, presentations: Record<string,unknown>[]) {
  const shown = presentations.flatMap(p => [p.text, p.json]).filter(present);
  return Object.fromEntries(Object.entries(outputs || {}).filter(([key,value]) => {
    if (present(value) && (key === 'text' || key === 'answer') && shown.some(item => sameContent(item, value))) return false;
    return true;
  }));
}
export function humanField(key: string, index: number, title?: string) {
  if (typeof title === 'string' && /[\u3400-\u9fff]/.test(title)) return title;
  if (Object.hasOwn(words, key)) return words[key];
  const name = fieldLabel(key);
  if (typeof name === 'string' && !name.startsWith('字段（')) return name;
  return /[\u3400-\u9fff]/.test(key) ? key : '内容 ' + (index + 1);
}
export function humanValue(value: unknown, field?: string) {
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (value == null || value === '') return '未填写';
  const text = String(value);
  return field && /^(?:status|task|decision|type|kind|risk_level|operator)$/.test(field) && Object.hasOwn(terms, text) ? terms[text] : text;
}
