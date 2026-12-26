'use client';
import {useMemo} from 'react';
import {ArrowRightOutlined, FileSearchOutlined} from '@ant-design/icons';
import type {Json} from '@/lib/api';
import {cleanValue,entries,humanField,humanValue,present,comparisonLabels} from '@/lib/workflow/history-values';
import AnswerBody, {ResultTable} from './answer-body';
import RunValues from './run-values';

const isObject=(value:unknown):value is Json=>!!value&&typeof value==='object'&&!Array.isArray(value);
const simple=(value:unknown)=>value==null||['number','boolean','string'].includes(typeof value);
const string=(value:unknown)=>typeof value==='string'?value:'';
const action=/^(?:advice|action|recommendation|recommendations|next_steps|next_step|建议|下一步|处理建议)$/i;
const issue=/^(?:warnings?|risks?|risk_level|questions|reminders|风险提示|提醒|注意事项)$/i;
const body=/^(?:text|answer|content|summary|result|message|outputs|structured_output|report|报告|结论|摘要)$/i;
function unwrap(value:unknown){
  let current=value;
  for(let i=0;isObject(current)&&i<8;i++){
    const fields=entries(current);
    if(fields.length!==1||!body.test(fields[0][0]))break;
    current=fields[0][1];
  }
  return current;
}

// A visual projection, never an approval or validation of the workflow result.
function Comparison({report}:{report:Json}){
  const summary=report.summary,rows:Json[]=report.rows;
  const doc=comparisonLabels(rows);
  const state:Record<string,string>={not_disclosed:'未披露',ambiguous:'待核对',not_applicable:'不适用',disclosed:'已披露'};

  const value=(cell:Json)=>simple(cell.value)&&cell.value!=null?humanValue(cell.value):typeof cell.disclosure==='string'&&Object.hasOwn(state,cell.disclosure)?state[cell.disclosure]:'待确认';
  const label=(row:Json)=>string(row.dimension)||'比较项';
  const advice=(row:Json)=>string(row.advice)||'本项没有给出建议，请核对原资料。';
  return <div className="comparison-result">
    {!!string(summary.objective)&&<h4>{summary.objective}</h4>}
    <div className="result-lead">
      <div className="result-label">综合建议</div>
      <AnswerBody text={string(summary.recommendation)||'未提供综合建议，请先核对材料。'}/>
      {!!string(summary.basis)&&<p>{summary.basis}</p>}
      {present(summary.conditions)&&<div className="compare-conditions"><strong>建议成立的前提</strong><Item value={summary.conditions}/></div>}
    </div>
    {present(report.questions)&&<section className="result-caution"><h4>还需确认</h4><Item value={report.questions}/></section>}
    <div className="result-label"><FileSearchOutlined/>逐项比较</div>
    {rows.map((row,i)=><details key={i} className="compare-group" open={i===0}>
      <summary><strong>{label(row)}</strong><span>{advice(row)}</span></summary>
      <div>{row.cells.map((cell:Json,k:number)=><section key={k}>
        <h5>{doc(cell)}</h5><b>{value(cell)}</b>
        {cell.disclosure!=='disclosed'&&cell.value!=null&&<small>{typeof cell.disclosure==='string'&&Object.hasOwn(state,cell.disclosure)?state[cell.disclosure]:'待确认'}</small>}
        {cell.value!=null&&!simple(cell.value)&&<RunValues value={cell.value}/>}
        <p>{string(cell.assessment)}</p>
        {Array.isArray(cell.sources)&&cell.sources.length>0&&<details>
          <summary>查看引文</summary>
          {cell.sources.map((src:Json,j:number)=><blockquote key={j}>{string(src?.quote)}
            <small>{src?.document_id===cell.document_id?doc(cell)+' · 引文 '+(j+1):'请核对引文所属资料'}</small>
          </blockquote>)}
        </details>}
      </section>)}</div>
    </details>)}
    {present(report.reminders)&&<section className="result-action"><h4>履约提醒</h4><RunValues value={report.reminders}/></section>}
    <details className="read-raw"><summary>查看详细数据</summary><pre>{JSON.stringify(report,null,2)}</pre></details>
  </div>;
}

function flatTable(value:unknown){
  if(!Array.isArray(value)||value.length<2||value.length>150||!value.every(isObject))return;
  const keys=entries(value[0]).map(([k])=>k);
  if(keys.length<2||keys.length>14||!value.every(row=>
    entries(row).every(([k,v])=>keys.includes(k)&&simple(v))&&keys.every(k=>Object.hasOwn(row,k)&&simple(row[k]))))return;
  const head=keys.map((key,i)=>humanField(key,i));
  // Avoid inventing labels for unmapped columns or conflating equally named fields.
  if(head.some(h=>/^内容 \d+$/.test(h))||new Set(head).size!==head.length)return;
  return {head,rows:value.map(row=>keys.map(k=>humanValue(row[k],k)))};
}

function Item({value,field}:{value:unknown;field?:string}){
  const table=flatTable(value);
  if(table)return <ResultTable {...table} format={false}/>;
  if(typeof value==='string')return <AnswerBody text={humanValue(value,field)}/>;
  if(simple(value))return <span>{humanValue(value,field)}</span>;
  if(Array.isArray(value)&&value.length<=50&&value.every(simple))
    return <ul>{value.map((v,i)=><li key={i}>{humanValue(v,field)}</li>)}</ul>;
  return <RunValues value={value}/>;
}

function Structured({value}:{value:Json}){
  const list=entries(value);
  const titles=list.filter(([key])=>body.test(key));
  const advice=list.filter(([key])=>action.test(key));
  const concerns=list.filter(([key])=>issue.test(key));
  const rest=list.filter(([key])=>!body.test(key)&&!action.test(key)&&!issue.test(key));
  const metrics=rest.filter(([,v])=>simple(v)&&String(v).length<=46);
  const extra=rest.filter(pair=>!metrics.includes(pair));
  if(!list.length)return <RunValues value={value}/>;
  const name=(key:string)=>humanField(key,list.findIndex(([k])=>k===key));
  return <>
    {titles.map(([key,v])=><div className="result-lead" key={key}>
      {titles.length>1&&<h4>{name(key)}</h4>}<Item value={v} field={key}/>
    </div>)}
    {!!metrics.length&&<dl className="result-numbers">
      {metrics.map(([key,v])=><div key={key}><dt>{name(key)}</dt><dd>{humanValue(v,key)}</dd></div>)}
    </dl>}
    {concerns.map(([key,v])=>present(v)&&<section key={key} className="result-caution">
      <h4>{name(key)}</h4><Item value={v} field={key}/>
    </section>)}
    {extra.map(([key,v])=><section key={key}><h4>{name(key)}</h4><Item value={v} field={key}/></section>)}
    {advice.map(([key,v])=><section key={key} className="result-action">
      <h4><ArrowRightOutlined/>{key==='advice'?'下一步':name(key)}</h4><Item value={v} field={key}/>
    </section>)}
    <details className="read-raw"><summary>查看详细数据</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
  </>;
}

export default function ResultContent({value}:{value:unknown}){
  const cleaned=useMemo(()=>cleanValue(value),[value]);
  const content=unwrap(cleaned);
  if(!present(content))return null;
  const compare=isObject(content)&&content.contract==='financing-report-v1'&&isObject(content.summary)
    &&Array.isArray(content.rows)&&content.rows.length>0&&content.rows.every((row:Json)=>
      row&&Array.isArray(row.cells)&&row.cells.length&&row.cells.every((cell:Json)=>isObject(cell)&&typeof cell.document_id==='string'));
  return <div className="result-content">
    {compare?<Comparison report={content as Json}/>:isObject(content)?<Structured value={content}/>:<Item value={content}/>}
  </div>;
}
