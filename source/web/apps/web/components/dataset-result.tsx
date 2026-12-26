'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'antd';
import * as echarts from 'echarts';
import { decimal, type Json, ratioText } from '@/lib/api';
import { JsonView } from './shared';

const moneyUnits: Record<string, string> = { CNY: '人民币元', EUR: '欧元', HKD: '港元', USD: '美元' };
const colors = [
  ['#74b9e5', '#addcf5'], ['#68c6b1', '#a0e1ce'],
  ['#eeb67a', '#ffdeaa'], ['#aaa3e2', '#d3ccf5'],
].map(([from, to]) => new echarts.graphic.LinearGradient(0, 0, 0, 1, [
  { offset: 0, color: from }, { offset: 1, color: to },
]));
const contrastColors = ['#266598', '#16765f', '#9c5013', '#7356a3'];
const amount = (row: Json, period: string) => row[period] ?? row.values?.[period] ?? null;
function money(value: unknown) {
  // Pad to cents without losing significant digits or converting money to a JS number.
  const formatted = decimal(value);
  if (!/^-?[\d,]+(\.\d+)?$/.test(formatted)) return formatted;
  const [whole, fraction = ''] = formatted.split('.');
  return whole + '.' + fraction.padEnd(2, '0');
}

function display(row: Json, period: string) {
  const value = amount(row, period);
  if (row.unit !== 'ratio') return money(value);
  const exact = ratioText(value);
  const parts = /^(-?)(\d+)(?:\.(\d+))?%$/.exec(exact);
  if (!parts) return exact;
  // Match the report's two percentage decimals. Never round the source values.
  const fraction = (parts[3] || '').padEnd(3, '0');
  const scaled = BigInt(parts[2] + fraction.slice(0, 2)) + BigInt(fraction[2] >= '5' ? 1 : 0);
  const digits = String(scaled).padStart(3, '0');
  return parts[1] + digits.slice(0, -2) + '.' + digits.slice(-2) + '%';
}

function explanation(code: string, metric: string) {
  if (code === 'ZERO_DENOMINATOR') {
    if (metric.endsWith('_yoy')) return '上年金额为 0，无法计算同比';
    if (metric === 'net_profit_margin') return '营业收入为 0，无法计算净利率';
    if (metric === 'debt_to_assets') return '资产总额为 0，无法计算资产负债率';
    return '计算时分母为 0';
  }
  if (code === 'MISSING_FACT' && metric.endsWith('_yoy')) return '缺少当年或上年的金额，无法比较';
  return code === 'MISSING_FACT' ? '计算所需的数据不全' : '请核对原始记录';
}

function Trend({ rows, periods, unit }: { rows: Json[]; periods: string[]; unit: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    const fontFamily = getComputedStyle(ref.current).fontFamily;
    const contrast = window.matchMedia('(prefers-contrast: more), (forced-colors: active)');
    const draw = () => chart.setOption({
      animation: false, color: contrast.matches ? contrastColors : colors,
      textStyle: { fontFamily, color: '#49687a' },
      tooltip: {
        trigger: 'axis', confine: true, renderMode: 'richText',
        axisPointer: { type: 'shadow', shadowStyle: { color: '#80bfe222' } },
        formatter: (items: unknown) => {
          const entries = (Array.isArray(items) ? items : [items]) as Json[];
          return [entries[0]?.axisValueLabel, ...entries.map(item => {
            const raw = item.data?.raw_amount;
            return item.seriesName + '  ' + money(raw) + (raw == null ? '' : ' ' + unit);
          })].join('\n');
        },
      },
      legend: { textStyle: { color: '#435f73' }, bottom: 0, type: 'scroll', icon: 'roundRect', itemWidth: 12, itemHeight: 8, itemGap: 20 },
      grid: { left: 4, right: 8, top: 19, bottom: 44, containLabel: true },
      xAxis: { type: 'category', data: periods, axisTick: { show: false },
        axisLine: { lineStyle: { color: '#d2e4ee' } }, axisLabel: { color: '#526f81', hideOverlap: true } },
      yAxis: { type: 'value', axisLabel: { color: '#556f80', fontSize: 11, formatter: (n: number) =>
        new Intl.NumberFormat('zh-CN', {notation: 'compact', maximumSignificantDigits: 4}).format(n) },
        splitLine: { lineStyle: { color: '#e2eef5', type: 'dashed' } } },
      series: rows.map(row => ({
        name: row.label, type: 'bar', barMaxWidth: 38, barGap: '14%',
        data: periods.map(period => {
          const raw = amount(row, period);
          // Only chart positions use floating-point numbers. Keep exact strings for reading and downloading.
          return { value: raw == null ? null : Number(raw), raw_amount: raw,
            itemStyle: { borderRadius: String(raw).startsWith('-') ? [0, 0, 4, 4] : [4, 4, 0, 0] } };
        }),
      })),
    });
    draw();
    contrast.addEventListener('change', draw);
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => {
      contrast.removeEventListener('change', draw);
      observer.disconnect();
      chart.dispose();
    };
  }, [rows, periods, unit]);
  return <div ref={ref} className="annual-chart" role="img"
    aria-label={rows.map(r => r.label).join('、') + '年度趋势，具体数字见年度明细'} />;
}

export default function DatasetResult({ dataset, chartSpec }: { dataset: Json; chartSpec?: Json }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<{ id: string; year: string }>();
  const rows: Json[] = useMemo(() => Array.isArray(dataset.rows) ? dataset.rows : [], [dataset.rows]);
  const years: string[] = useMemo(() => {
    const columns: Json[] = Array.isArray(dataset.columns) ? dataset.columns : [];
    const keys = columns.filter(c => c.key !== 'label').map(c => String(c.key));
    return keys.length ? keys : (dataset.query?.periods ?? []);
  }, [dataset.columns, dataset.query?.periods]);
  const year = choice && choice.id === dataset.id && years.includes(choice.year)
    ? choice.year : years[years.length - 1];
  useEffect(() => {
    const scroller = viewport.current;
    if (!scroller) return;
    const reveal = () => {
      const chosen = scroller.querySelector('thead [data-current=true]')?.getBoundingClientRect();
      const first = scroller.querySelector('thead th:first-child')?.getBoundingClientRect();
      const container = scroller.getBoundingClientRect();
      if (!chosen || !first || !container.width) return;
      if (chosen.right > container.right) scroller.scrollLeft += chosen.right - container.right + 1;
      else if (chosen.left < first.right) scroller.scrollLeft += chosen.left - first.right - 1;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(scroller);
    reveal();
    return () => observer.disconnect();
  }, [year, years]);
  const currency = dataset.query?.currency || 'CNY';
  const unit = moneyUnits[currency] ?? currency;
  const warnings: Json[] = Array.isArray(dataset.warnings) ? dataset.warnings : [];
  const byCode = new Map(rows.map(row => [row.metric_code, row]));
  const series = useMemo(() => {
    const selected = Array.isArray(chartSpec?.series) ? chartSpec.series : ['revenue', 'net_profit'];
    return rows.filter(row => selected.includes(row.metric_code) && row.unit !== 'ratio');
  }, [rows, chartSpec?.series]);
  const headline = [...new Set([...series, ...rows.filter(row => row.unit !== 'ratio'),
    ...rows.filter(row => ['net_profit_margin', 'debt_to_assets'].includes(row.metric_code))])].slice(0, 3);
  const mismatch = chartSpec && chartSpec.dataset_id !== dataset.id;
  return <section className="annual-report" aria-label="年度指标对比">
    <div className="annual-head">
      <div><h2>年度指标对比</h2><span>{dataset.synthetic ? '合成数据' : '业务数据'}</span></div>
      <small>金额单位 · {unit}</small>
    </div>
    {mismatch && <Alert type="error" showIcon message="图表与这份报告的数据来源不一致，暂不显示图表。"/>}
    {!!year && headline.length > 0 && <div className="annual-overview">
      <div className="annual-highlights">
        <div className="annual-period" role="group" aria-label="查看年份">
          {years.map(p => <button type="button" key={p} aria-pressed={year === p}
            onClick={() => setChoice({id:dataset.id, year:p})}>{p} 年</button>)}
        </div>
        <dl aria-live="polite" aria-atomic="true">
          {headline.map(row => {
            const growth = byCode.get(row.metric_code + '_yoy');
            return <div key={row.metric_code}>
              <dt>{row.label}</dt>
              <dd>{display(row,year)}</dd>
              {growth && amount(growth, year) != null && <dd className="annual-change">同比 {display(growth, year)}</dd>}
            </div>;
          })}
        </dl>
      </div>
      {!mismatch && series.length > 0 && <Trend rows={series} periods={years} unit={unit}/>}
    </div>}
    <div className="annual-scroll" ref={viewport} tabIndex={0} role="region" aria-label="年度明细">
      <table><thead><tr><th scope="col">指标</th>
        {years.map(p => <th scope="col" data-current={p === year} key={p}>{p} 年</th>)}
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.metric_code}>
        <th scope="row">{row.label}</th>
        {years.map(period => {
          const reason = row.reasons?.[period];
          const note = reason && explanation(reason, row.metric_code);
          return <td key={period} data-current={period === year} title={note || (row.unit === 'ratio' ? ratioText(amount(row, period)) : undefined)}>
            {display(row, period)}{note && <span className="annual-sr">（{note}）</span>}
          </td>;
        })}
      </tr>)}</tbody></table>
    </div>
    {warnings.length > 0 && <details className="annual-notes">
      <summary>{warnings.length} 处数据无法计算，表中用“—”标记</summary>
      <ul>{warnings.map((warning,i) => <li key={i}>
        {warning?.period && warning.period+' 年 · '}{byCode.get(warning?.metric_code)?.label || '指标'}，
        {explanation(warning?.code, String(warning?.metric_code ?? ''))}。
      </li>)}</ul>
    </details>}
    <details className="annual-sources">
      <summary>数据来源与计算方法</summary>
      <p>同比 =（本年金额 − 上年金额）÷ 上年金额的绝对值。净利率 = 净利润 ÷ 营业收入。资产负债率 = 负债总额 ÷ 资产总额。</p>
      {!!dataset.source_refs?.length && <ol>{dataset.source_refs.map((s:string,i:number) => <li key={i}>{s}</li>)}</ol>}
      <dl>
        <div><dt>数据集编号</dt><dd>{dataset.id}</dd></div>
        <div><dt>快照编号</dt><dd>{dataset.snapshot_id}</dd></div>
        <div><dt>指标版本</dt><dd>{dataset.metric_version}</dd></div>
      </dl>
      <details><summary>查看原始数据</summary><JsonView value={dataset}/></details>
    </details>
  </section>;
}
