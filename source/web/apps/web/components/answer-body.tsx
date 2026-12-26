'use client';
import {useId, useState, type ReactNode} from 'react';

// Only a small text subset. No HTML, Markdown links, embeds or network requests.
type Annotation=(value:string)=>ReactNode;
function inline(value: string,mark:Annotation=v=>v) {
  return value.split(/(\*\*[^*\n]{1,500}\*\*|\x60[^\x60\n]{1,500}\x60)/g).map((token, i) =>
    i % 2 === 0 ? mark(token) : token.startsWith('**')
      ? <b key={i}>{mark(token.slice(2, -2))}</b> : <code key={i}>{token.slice(1, -1)}</code>);
}
function cells(line:string){
  if(!line.includes('|') || line.includes('\\|') || line.includes('\x60') || line.length>16000)return [];
  return line.trim().replace(/^\||\|$/g,'').split('|').map(value=>value.trim());
}
const plain=(value:string)=>value.replace(/\*\*/g,'').trim();

type Series={column:number;label:string;values:number[]};
function quantity(text:string){
  if(text.length>64)return;
  const match=/^([+-]?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?)\s*(亿元|万元|元|%|％|天|笔|单|份|人|个|次|万|小时|件)?$/.exec(plain(text));
  if(!match)return;
  const num=Number(match[1].replaceAll(',',''));
  if(!Number.isFinite(num)||Math.abs(num)>Number.MAX_SAFE_INTEGER)return;
  return {num,unit:(match[2]||'').replace('％','%')};
}

// Figure coordinates are advisory. Never round, re-sum or change the
// values shown to the reader. Ambiguous units/identifiers remain tables.
export function chartColumns(head:string[],rows:string[][]):Series[]{
  if(rows.length<3||rows.length>12||head.length<2||head.length>16||rows.some(row=>row.length!==head.length))return [];
  const names=rows.map(r=>plain(r[0]));
  if(new Set(names).size!==names.length||names.some(x=>!x||x.length>18||/合计|总计|小计|平均|^(?:total|subtotal)$/i.test(x)))return [];
  if(head.some(h=>/^(?:币种|单位|货币|currency|unit)$/i.test(plain(h))))return [];
  const candidates:Series[]=[];
  for(let column=1;column<head.length;column++){
    const label=plain(head[column]);
    if(!label||label.length>32||/编号|日期|年度|序号|账号|标识|编码|代码|电话|手机|单号|(?:^|_)(?:id|code|date|year|no)(?:$|_)/i.test(label))continue;
    const unit=/(?:[（(](亿元|万元|元|%|％|天|笔|单|份|人|个|次|万|小时|件)[）)])$/.exec(label)?.[1]?.replace('％','%');
    if(!unit&&/[()（）]|美元|欧元|千元|币|比例|百分比/.test(label))continue;
    if(!unit&&!/金额|回款|余额|费用|成本|流入|流出|支出|收入|净额|资金|利息|利润|款项|数量|笔数|件数|占比|增长率|利率|天数|人数|销量|[额率]$/.test(label))continue;
    const found=rows.map(row=>quantity(row[column]));
    if(found.some(v=>!v)||new Set(found.map(v=>v?.unit)).size>1)continue;
    const suffix=found[0]?.unit;
    if(unit&&suffix&&unit!==suffix)continue;
    candidates.push({column,label:label+(!unit&&suffix?'（'+suffix+'）':''),values:found.map(v=>v!.num)});
  }
  return candidates.filter(item=>candidates.filter(other=>other.label===item.label).length===1);
}

function Plot({head,rows,series,metrics}:{head:string[];rows:string[][];series:Series;metrics:Series[]}){
  const id=useId().replace(/[^a-z0-9_-]/gi,'');
  const {column,values}=series;
  // Details come straight from this row. Never aggregate or round a displayed value.
  const [rowName,selectRow]=useState<string>();
  const selected=rows.find(row=>plain(row[0])===rowName);
  const compare=metrics.length>1;
  const panel='plot-'+id;
  const low=Math.min(...values,0),high=Math.max(...values,0);
  const y=(value:number)=>100-100*(value-low)/(high-low||1);
  const zero=y(0);
  const trend=/期间|日期|时段|年月|年度|月份|季度|周次|时间/.test(plain(head[0]));
  // Reserve the measured characters for each value. Short weekly series
  // should fit a phone, larger datasets scroll inside the chart only.
  const width=(s:string)=>Array.from(plain(s)).reduce((w,c)=>w+(c.charCodeAt(0)>127?15:9),0);
  const step=Math.max(52,...rows.map(r=>Math.max(width(r[column])+16,width(r[0])+10)));
  const pts=values.map((v,i)=>({x:(i+.5)*100/rows.length,y:y(v)}));
  const coords=pts.map(p=>[p.x,p.y].join(',')).join(' ');
  return <><div className="result-plot" tabIndex={0} role="region" aria-label={series.label+'，按原表顺序展示'}>
    <div className="plot-surface" style={{minWidth:rows.length*step,gridTemplateColumns:'repeat('+rows.length+',minmax(0,1fr))'}}>
      <div className="plot-graph" aria-hidden="true">
        <i className="plot-zero" style={{top:zero+'%'}}/>
        {trend&&<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs><linearGradient id={'wash'+id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--plot-accent)" stopOpacity=".22"/><stop offset="1" stopColor="var(--plot-accent)" stopOpacity=".03"/>
          </linearGradient></defs>
          <polygon points={pts[0].x+','+zero+' '+coords+' '+pts[pts.length-1].x+','+zero} fill={'url(#wash'+id+')'}/>
          <polyline points={coords} fill="none" stroke="var(--plot-accent)" strokeWidth="2.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        </svg>}
      </div>
      {rows.map((row,i)=><div className="plot-column" key={i} data-active={compare&&selected===row}>
        <span className="plot-period" title={plain(row[0])}>{plain(row[0])}</span>
        <b className="plot-label" style={{top:(!trend&&values[i]<0?zero:pts[i].y)+'%'}}>{plain(row[column])}</b>
        {trend?<i className="plot-dot" style={{top:pts[i].y+'%'}}/>:
         <i className="plot-bar" style={{top:Math.min(pts[i].y,zero)+'%',height:Math.abs(pts[i].y-zero)+'%'}}/>}
        {compare&&<button type="button" className="plot-pick"
          aria-label={'查看'+plain(row[0])+'的各项数据'} aria-expanded={selected===row} aria-controls={panel}
          onKeyDown={e=>{if(e.key==='Escape'&&selected){e.stopPropagation();selectRow(undefined)}}}
          onClick={()=>selectRow(selected===row?undefined:plain(row[0]))}/>}
      </div>)}
    </div>
  </div>
  {compare&&<div id={panel} className="plot-readout" aria-live="polite" aria-atomic="true">
    {selected?<><strong>{plain(selected[0])}</strong>
      <dl>{metrics.map(m=><div key={m.column} data-chosen={column===m.column}>
        <dt>{m.label}</dt><dd>{plain(selected[m.column])}</dd>
      </div>)}</dl>
      <button type="button" aria-label="收起所选数据" onClick={e=>{
        const figure=e.currentTarget.closest('figure');
        figure?.querySelector<HTMLButtonElement>('.plot-pick[aria-expanded=true]')?.focus({preventScroll:true});
        selectRow(undefined);
      }}>×</button>
    </>:<span>{trend?'点选图中的日期或时段，查看当期数据':'点选柱形，查看对应数据'}</span>}
  </div>}
  </>;
}

export function ResultTable({head,rows,format=true,mark,plot=true}:{head:string[];rows:string[][];format?:boolean;mark?:Annotation;plot?:boolean}){
  const series=plot?chartColumns(head,rows):[];
  const [mode,switchTo]=useState<'chart'|'table'>(series.length?'chart':'table');
  const [selection,select]=useState<number>();
  const chosen=series.find(s=>s.column===selection) || series.find(s=>/期末余额|余额|净额/.test(s.label)) || series[0];
  const chart=!!chosen&&mode==='chart';
  const show=format?(v:string)=>inline(v,mark):(v:string)=>v;
  return <figure className="result-figure">
    {!!chosen&&<figcaption>
      {chart&&series.length>1?<select aria-label="选择图表指标" value={chosen.column}
        onChange={e=>select(Number(e.target.value))}>
          {series.map(s=><option key={s.column} value={s.column}>{s.label}</option>)}
        </select>:<strong>{chart?chosen.label:'全部明细'}</strong>}
      <div className="result-switch" role="group" aria-label="展示方式">
        <button type="button" aria-pressed={chart} onClick={()=>switchTo('chart')}>图表</button>
        <button type="button" aria-pressed={!chart} onClick={()=>switchTo('table')}>明细</button>
      </div>
    </figcaption>}
    {chart?<Plot head={head} rows={rows} series={chosen} metrics={series}/>:
      <div className="answer-grid" role="region" tabIndex={0} aria-label="结果表格">
        <table><thead><tr>{head.map((x,j)=><th key={j} scope="col">{show(x)}</th>)}</tr></thead>
          <tbody>{rows.map((row,k)=><tr key={k}>{row.map((x,j)=>
            <td key={j} data-label={plain(head[j])}><span>{show(x)}</span></td>)}</tr>)}</tbody>
        </table>
      </div>}
  </figure>;
}


export default function AnswerBody({text,mark}:{text:string;mark?:Annotation}){
  const lines=text.split(/\r?\n/);
  const blocks:ReactNode[]=[];
  let start=0;
  function flush(end:number){
    const content=lines.slice(start,end).join('\n').trim();
    if(content)blocks.push(<p key={'p'+start}>{inline(content,mark)}</p>);
  }
  for(let i=0;i<lines.length;i++){
    const line=lines[i],key='b'+i;
    if(!line.trim()){flush(i);start=i+1;continue;}
    if(/^\s*\x60\x60\x60/.test(line)){
      flush(i);
      const begin=i;
      while(++i<lines.length && !/^\s*\x60\x60\x60\s*$/.test(lines[i])){}
      blocks.push(<pre key={key}><code>{lines.slice(i===lines.length?begin:begin+1,i).join('\n')}</code></pre>);
      start=i+1;continue;
    }
    const title=line.match(/^#{1,5}\s+(.+)$/);
    if(title){
      flush(i);
      blocks.push(<h4 key={key}>{inline(title[1],mark)}</h4>);
      start=i+1;continue;
    }
    // Only promote an explicit heading, amount or action label. Keep the author's
    // number, sign and unit exactly as written. Never calculate a new value here.
    if(i===0&&/^(?:核对结果|审核结果|审阅结论|预测结果|比选结果|分析结果|处理结果|核对结论)(?:（[^）]{1,28}）)?[：:]?$/.test(line)){
      blocks.push(<h4 key={key}>{line}</h4>);
      start=i+1;continue;
    }
    const metric=line.match(/^(金额合计|合计金额|合计支出|合计收入|可用余额|净现金流|现金缺口|期末余额|预计节省|报销总额|报销金额|到账金额|年化利率)([：:]\s*|\s+)([¥￥]?\s*[+−-]?[\d,]+(?:\.\d+)?(?:\s*(?:万?元|%|万元人民币|亿元|[A-Z]{3}))?)(\s*(?:\[?[\w.-]{1,70}:[\w.:-]{12,1500}\]?)?)$/);
    if(metric){
      flush(i);
      blocks.push(<div className="reading-amount" key={key}><span>{metric[1]}{metric[2]}</span><b>{metric[3]}</b>{inline(metric[4],mark)}</div>);
      start=i+1;continue;
    }
    const advice=line.match(/^(核心结论|结论|建议|综合建议|下一步|处理建议|注意事项|待确认|风险提示|需要补充)([：:])(.+)$/);
    if(advice){
      flush(i);
      const tone=/^(?:注意事项|待确认|风险提示|需要补充)$/.test(advice[1])?'caution':'next';
      blocks.push(<p key={key} className="reading-focus" data-tone={tone}><strong>{advice[1]}{advice[2]}</strong>{inline(advice[3],mark)}</p>);
      start=i+1;continue;
    }
    const quote=line.match(/^>\s+(.+)$/);
    if(quote){
      flush(i);
      blocks.push(<blockquote key={key}>{inline(quote[1],mark)}</blockquote>);
      start=i+1;continue;
    }
    const ordered=/^(\d{1,3})[.)、]\s+(.+)$/;
    const bullet=/^[-*+•]\s+(.+)$/;
    const number=line.match(ordered);
    if(number||bullet.test(line)){
      flush(i);
      const items=[];
      let end=i;
      while(end<lines.length){
        const match=lines[end].match(number?ordered:bullet);
        if(!match)break;
        items.push(<li key={end} value={number?Number(match[1]):undefined}>{inline(match[number?2:1],mark)}</li>);
        end++;
      }
      blocks.push(number?<ol key={key}>{items}</ol>:<ul key={key}>{items}</ul>);
      i=end-1;start=end;continue;
    }
    const head=cells(line);
    if(head.length<2||head.length>16||i+2>=lines.length)continue;
    const delimiter=cells(lines[i+1]);
    if(delimiter.length!==head.length||!delimiter.every(x=>/^:?-{3,}:?$/.test(x)))continue;
    let end=i+2;
    const rows:string[][]=[];
    while(end<lines.length){
      const row=cells(lines[end]);
      if(row.length!==head.length)break;
      rows.push(row);end++;
    }
    if(!rows.length||(end<lines.length&&lines[end].trim().startsWith('|')))continue;
    flush(i);
    blocks.push(<ResultTable key={key} head={head} rows={rows} mark={mark}/>);
    start=end;i=end-1;
  }
  flush(lines.length);
  return <div className="answer-body">{blocks}</div>;
}
