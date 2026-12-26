'use client';

import {useState} from 'react';
import {Button, Input, Select, Table, Tag} from 'antd';
import {type Json, time} from '@/lib/api';
import {runFilters, runHref, runListPage, type RunAsset} from '@/lib/run-links';
import {Status, statusNames} from './shared';
import {SearchOutlined} from '@ant-design/icons';
import styles from './run-directory.module.css';

const pageSize = 6;

type Props = {
  runs: Json[];
  onNavigate?:(target:string)=>unknown;
  scope?: RunAsset;
  assetName: string;
  loading: boolean;
  ready: boolean;
};

export default function RunDirectory({runs, scope, assetName, loading, ready,onNavigate}: Props) {
  const [page, setPage] = useState(() => typeof window === 'undefined' ? 1 : runListPage(location.search));
const [filters, setFilters] = useState(() => runFilters(typeof window === 'undefined' ? '' : window.location.search));
  const needle = filters.query.trim().toLowerCase();
  const filtered = Boolean(needle || filters.status);
  const matches = filtered ? runs.filter(run => {
    if (filters.status && filters.status !== run.status) return false;
    const asset = run.source_asset;
    const kind = asset?.kind ?? scope?.kind;
    return [run.id, asset?.name, scope && assetName, kind === 'agent' ? '智能体' : kind === 'workflow' ? '工作流' : '']
      .some(value => typeof value === 'string' && value.toLowerCase().includes(needle));
  }) : runs;
  const statuses = [...new Set<string>(runs.map(run => run.status).filter(Boolean))];
  if (filters.status && !statuses.includes(filters.status)) statuses.push(filters.status);
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / pageSize)));
  const detailHref = (run: Json) => runHref(scope, run.id, current, filters);
  function replaceList(url:string){
    history.replaceState(history.state,'',url);
    window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:true,filters:true}}));
  }
  function filter(next: typeof filters) {
    setPage(1);
    setFilters(next);
    replaceList(runHref(scope,undefined,1,next));
  }
  function source(run: Json) {
    const asset = run.source_asset;
    const kind = asset?.kind ?? scope?.kind;
    const name = asset?.name || (scope && assetName) ||
      (asset?.temporary ? '临时工作流' : kind ? '项目名称不可见' : '来源未记录');
    const label = <>
      <span className={styles.asset}>
        {kind && <Tag color={kind === 'agent' ? 'blue' : 'green'}>{kind === 'agent' ? '智能体' : '工作流'}</Tag>}
        <strong title={asset?.id ? name + ' · ' + asset.id : name}>{name}</strong>
      </span>
      <span className={styles.number} title={run.id}>编号 {run.id.length > 18 ? run.id.slice(0,8)+'…'+run.id.slice(-6) : run.id}</span>
    </>;
    return run.metadata_only
      ? <div className={styles.source}>{label}<Tag>仅能查看状态</Tag></div>
      : <a className={styles.source} href={detailHref(run)}>{label}</a>;
  }

  return <div className={styles.directory}>
{(runs.length > 0 || filtered) && <div className="yai-run-filter" role="search" aria-label="筛选运行记录">
      <Input prefix={<SearchOutlined/>} allowClear maxLength={96} value={filters.query} aria-label="搜索项目名称或运行编号"
        placeholder={scope ? '搜索运行编号' : '搜索项目名称或运行编号'}
        onChange={event => filter({...filters, query: event.target.value})}/>
      <Select aria-label="运行状态" value={filters.status} onChange={status => filter({...filters, status})}
        options={[{value:'', label:'全部状态'}, ...statuses.map(value => ({value, label:statusNames[value] || "状态待确认"}))]}/>
      {filtered && <><span role="status">匹配 {matches.length} 条</span><Button type="link" onClick={() => filter({query:'',status:''})}>清除筛选</Button></>}
    </div>}
    <Table<Json> rowKey="id" size="middle" dataSource={matches} tableLayout="fixed"
      loading={loading}
      locale={{emptyText: ready ? (filtered ? '没有匹配记录，试试其他项目名或状态。' : scope ? '这个项目还没有运行记录。运行一次后，就能在这里查看过程。' : '还没有运行记录。可以从工作台开始一个任务。') : loading ? '正在读取' : '记录尚未加载，请点击刷新记录'}}
      onRow={run => run.metadata_only ? {} : {
        style: {cursor: 'pointer'},
        onClick: event => {
          if (!(event.target as HTMLElement).closest('a,button') && !window.getSelection()?.toString()) {
            if(onNavigate)onNavigate(detailHref(run));else window.location.assign(detailHref(run));
          }
        },
      }}
      pagination={{pageSize, current, hideOnSinglePage: true, showSizeChanger: false, showLessItems: true,
        onChange: next => {
          setPage(next);
          replaceList(runHref(scope,undefined,next,filters));
        },
      }}
      columns={[
        {title: '智能体 / 工作流', dataIndex: 'id', render: (_, run) => source(run)},
        {title: '状态', dataIndex: 'status', width: 96, render: value => <Status value={value}/>},
        {title: '模式', dataIndex: 'mode', width: 112, render: value => <Tag>{value === 'demo' ? '流程执行' : value === 'model' ? '模型执行' : '未记录'}</Tag>},
        {title: '开始时间', dataIndex: 'created_at', width: 178, render: time},
        {title: '操作', key: 'detail', width: 146, render: (_,run) => run.metadata_only
          ? <span>仅状态</span>
          : <span className="run-ways">
            {run.status==='succeeded'&&<a href={detailHref(run)+'&view=results'}
              aria-label={'查看运行结果 '+(run.source_asset?.name||assetName||'')+' '+time(run.created_at)}>看结果</a>}
            <a className="yai-see-run" href={detailHref(run)} aria-label={'查看运行详情 '+(run.source_asset?.name || assetName || '')+' '+time(run.created_at)}>查看画布</a></span>},
      ]}
    />
  </div>;
}
