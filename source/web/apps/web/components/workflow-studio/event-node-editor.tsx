'use client';
import {useEffect, useState} from 'react';
import {request, send} from '@/lib/api';
import {errorMessage} from '@/lib/errors';
import type {Schema, VariableOption, WorkflowNode} from '@/lib/workflow/types';
import {ValueField} from './schema-fields';
import styles from './studio.module.css';

const types = {string: '文本', integer: '整数', number: '数字', boolean: '布尔值', array: '列表', object: '对象'};
type Field = {name: string; type: keyof typeof types; required: boolean};
type EventDefinition = {id: string; name: string; fields: Field[]};

function outputSchema(event: EventDefinition): Schema {
  return {type: 'object', properties: {
    event_id: {type: 'string'}, occurrence_id: {type: 'string'}, source_run_id: {type: 'string'},
    payload: {type: 'object', properties: Object.fromEntries(event.fields.map(field => [field.name, {type: field.type}]))},
  }};
}

function localDate(value?: string) {
  if (!value) return '';
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf())) return '';
  return new Date(time.valueOf() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function EventNodeEditor({node, variables, onChange, onValidity}: {
  node: WorkflowNode; variables: VariableOption[]; onChange: (patch: Partial<WorkflowNode>) => void;
  onValidity: (valid: boolean) => void;
}) {
  const [events, setEvents] = useState<EventDefinition[]>([]);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [fields, setFields] = useState<Field[]>([]);
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const trigger = node.type === 'trigger';
  const event = events.find(item => item.id === node.config.event_id);
  const payload = node.inputs?.payload || {};
  const schedule = node.config.schedule || 'immediate';
  const validTime = schedule === 'immediate' || schedule === 'delay' && Number.isInteger(node.config.delay_seconds) &&
    node.config.delay_seconds > 0 && node.config.delay_seconds <= 31536000 ||
    schedule === 'at' && !!localDate(node.config.scheduled_at);
  const valid = !!event && (trigger || (validTime && event.fields.every(field =>
    (!field.required || Object.hasOwn(payload, field.name)) && !invalid[field.name])));
  const fieldError = fields.some(field => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(field.name)) ||
    new Set(fields.map(field => field.name)).size !== fields.length;

  useEffect(() => {
    const controller = new AbortController();
    request<{items: EventDefinition[]}>('/workflows/events', {signal: controller.signal})
      .then(value => setEvents(value.items))
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    return () => controller.abort();
  }, []);

  useEffect(() => { onValidity(valid); }, [valid, onValidity]);

  function choose(next?: EventDefinition) {
    setInvalid({});
    if (trigger) {
      onChange({config: next ? {event_id: next.id} : {}, output_schema: next ? outputSchema(next) : undefined});
    } else {
      onChange({config: {...node.config, event_id: next?.id || '', schedule}, inputs: {payload: {}}});
    }
  }

  async function create() {
    if (!name.trim() || fieldError || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await send<EventDefinition>('/workflows/events', {name: name.trim(), fields});
      setEvents(previous => [...previous, created]);
      choose(created);
      setCreating(false);
      setName('');
      setFields([]);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  function editField(index: number, patch: Partial<Field>) {
    setFields(previous => previous.map((field, i) => i === index ? {...field, ...patch} : field));
  }

  return <div className={styles.nodeSettings}>
    <p>{trigger ? '事件到达时，从此节点启动一条独立运行。' : '在指定时间发出事件。原流程随后继续执行。'}</p>
    <label className={styles.field}><span>事件</span>
      <select aria-label="事件" value={node.config.event_id || ''} onChange={e => choose(events.find(item => item.id === e.target.value))}>
        <option value="">请选择已创建的事件</option>
        {events.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {event && <p className={styles.hint}>事件 ID：<code>{event.id}</code></p>}
    <button type="button" onClick={() => setCreating(value => !value)}>{creating ? '收起创建' : '新建事件'}</button>
    {error && <p role="alert">{error}</p>}
    {creating && <section className={styles.editorSection} aria-label="新建事件">
      <label className={styles.field}><span>事件名称</span>
        <input value={name} maxLength={120} onChange={e => setName(e.target.value)}/>
      </label>
      {fields.map((field, index) => <div className={styles.fieldList} key={index}>
        <label className={styles.field}><span>字段名</span>
          <input value={field.name} onChange={e => editField(index, {name: e.target.value})}/>
        </label>
        <label className={styles.field}><span>字段类型</span>
          <select value={field.type} onChange={e => editField(index, {type: e.target.value as Field['type']})}>
            {Object.entries(types).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={field.required} onChange={e => editField(index, {required: e.target.checked})}/>必填</label>
        <button type="button" onClick={() => setFields(previous => previous.filter((_, i) => i !== index))}>移除字段</button>
      </div>)}
      {fieldError && <p role="alert">字段名须唯一，以英文字母或下划线开头。</p>}
      <button type="button" disabled={fields.length >= 32} onClick={() => setFields(previous => [...previous, {name: '', type: 'string', required: true}])}>添加字段</button>
      <button type="button" disabled={!name.trim() || fieldError || busy} onClick={() => void create()}>创建事件</button>
    </section>}
    {trigger && event && <p>下游可读取事件字段：{event.fields.map(field => field.name).join('、') || '无字段'}。</p>}
    {!trigger && event && <>
      <label className={styles.field}><span>触发时间</span>
        <select aria-label="触发时间" value={schedule} onChange={e => onChange({config: {event_id: event.id, schedule: e.target.value}})}>
          <option value="immediate">立即触发</option>
          <option value="at">指定时间触发</option>
          <option value="delay">到达此节点后延迟触发一次</option>
        </select>
      </label>
      {schedule === 'delay' && <label className={styles.field}><span>延迟秒数</span><input type="number" min={1} max={31536000}
        value={node.config.delay_seconds ?? ''} onChange={e => onChange({config: {...node.config, delay_seconds: e.target.valueAsNumber || undefined}})}/></label>}
      {schedule === 'at' && <label className={styles.field}><span>指定时间（本地时区）</span><input type="datetime-local"
        value={localDate(node.config.scheduled_at)} onChange={e => onChange({config: {...node.config, scheduled_at: e.target.value ? new Date(e.target.value).toISOString() : undefined}})}/></label>}
      {event.fields.map(field => <ValueField key={field.name} name={field.name} schema={{type: field.type}}
        value={payload[field.name]} variables={variables} required={field.required} allowReferences
        onValidity={ok => setInvalid(previous => previous[field.name] === !ok ? previous : {...previous, [field.name]: !ok})}
        onChange={value => {
          const next = {...payload};
          if (value === undefined) delete next[field.name]; else next[field.name] = value;
          onChange({inputs: {payload: next}});
        }}/>)}
    </>}
  </div>;
}
