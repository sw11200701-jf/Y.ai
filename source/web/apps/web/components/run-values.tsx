'use client';
import { useMemo, useState } from 'react';
import { cleanValue, entries, humanField, humanValue, present } from '@/lib/workflow/history-values';
import type { Json } from '@/lib/api';
import styles from './run-canvas.module.css';

function Value({value, field, schema, depth = 0}: {value: unknown; field?: string; schema?: Json; depth?: number}) {
  const [limit, setLimit] = useState(5);
  const [expanded, setExpanded] = useState(false);
  if (depth > 7) return <small>还有更多层级，可在下方查看详细数据。</small>;
  if (!value || typeof value !== 'object') {
    const text = humanValue(value, field);
    return <span className={styles.text}>{text.length > 520 && !expanded ? text.slice(0, 520) + '…' : text}
      {text.length > 520 && <button type="button" className={styles.link} aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '展开全文'}</button>}</span>;
  }
  if (Array.isArray(value)) {
    if (!value.length) return <span>没有匹配的内容</span>;
    return <div className={styles.group}>{value.slice(0,limit).map((item,i) => {
      const label = item && typeof item === 'object' && [item.dimension, item.title, item.name, item.file_name, item.label]
        .find(text => typeof text === 'string' && text.trim());
      return item && typeof item === 'object' ? <details className={styles.piece} key={i} open={i === 0 && depth < 2}>
        <summary>{label || '第 ' + (i+1) + ' 项'}</summary><Value value={item} depth={depth+1} schema={schema?.items}/>
      </details> : <div className={styles.item} key={i}><Value value={item} depth={depth+1}/></div>;
    })}
    {value.length > limit && <button type="button" className={styles.link} onClick={() => setLimit(limit+10)}>继续查看（还有 {value.length-limit} 项）</button>}</div>;
  }
  const obj = value as Json;
  if (obj.truncated === true && ('preview' in obj || Object.keys(obj).length === 1)) {
    return <div><small>内容较长，记录只保留了部分内容。</small>
      {typeof obj.preview === 'string' && <details className={styles.piece}><summary>查看已保存的部分</summary><Value value={obj.preview}/></details>}</div>;
  }
  const pairs = entries(obj);
  if (!pairs.length) return <small>没有可直接显示的内容。</small>;
  if (pairs.length === 1 && /^(?:text|answer|prompt|result|values|structured_output|content|message|outputs|inputs|value)$/.test(pairs[0][0])) {
    return <Value value={pairs[0][1]} field={pairs[0][0]} depth={depth+1} schema={schema?.properties?.[pairs[0][0]] || schema}/>;
  }
  return <dl className={styles.fields}>{pairs.slice(0,limit+3).map(([key,v],i) => {
    const config = schema?.properties?.[key];
    return <div key={key}><dt>{humanField(key, i, config?.title)}{Array.isArray(v) ? ' · ' + v.length + ' 项' : ''}</dt>
      <dd><Value value={v} field={key} schema={config} depth={depth+1}/></dd></div>;
  })}
    {pairs.length > limit+3 && <div><dt>其他内容</dt><dd><button type="button" className={styles.link} onClick={() => setLimit(limit+10)}>展开更多</button></dd></div>}
  </dl>;
}

export default function RunValues({value, schema, empty = '这一步没有单独保存内容。'}: {value: unknown; schema?: Json; empty?: string}) {
  const cleaned = useMemo(() => cleanValue(value), [value]);
  if (!present(cleaned)) return <p className={styles.muted}>{empty}</p>;
  return <div className={styles.values}>
    <Value value={cleaned} schema={schema}/>
    {typeof cleaned === 'object' && <details className={styles.raw}>
      <summary>查看详细数据</summary><pre>{JSON.stringify(cleaned, null, 2)}</pre>
    </details>}
  </div>;
}
