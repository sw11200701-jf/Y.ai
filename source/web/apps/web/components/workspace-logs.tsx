'use client';
import { useEffect, useState } from 'react';
import { Button, Input, Space, Table, Tabs, Tag, Typography } from 'antd';
import {runHref} from '@/lib/run-links';
import {canOpenPage} from '@/lib/permissions';
import {useSession} from './auth-gate';
import { currentIdentityEpoch, request, time } from '@/lib/api';
import { formatError, type FormattedError } from '@/lib/errors';
import { ErrorBanner, PageTitle } from './shared';

const categories = { all:'全部日志', error:'报错日志', login:'登录日志', operation:'操作日志' };
const sources: Record<string,string> = { request:'接口', browser:'页面', run:'任务', audit:'操作审计' };
type Category = keyof typeof categories;
type Log = { id:string; category:Exclude<Category,'all'>; source:string; action:string; actor?:string;
  status?:number; code?:string; request_id?:string; run_id?:string; created_at:string };
type Result = { items:Log[]; has_more:boolean };
const empty: Result = { items:[], has_more:false };


const operations:Record<string,string>={
  GET:'查看',PUT:'更新',POST:'提交',DELETE:'删除',PATCH:'修改',
};
const areas:Record<string,string>={
  auth:'登录与账号',agents:'智能体',workflows:'工作流',runs:'运行记录',models:'模型',plugins:'插件',
  'model-providers':'模型平台',databases:'数据库',database:'数据表',knowledge:'知识文档',
  'knowledge-bases':'知识库',users:'账号',roles:'角色',approvals:'审批',attachments:'附件',
  'data-access':'资料权限','workspace-logs':'系统日志',reports:'报告',capabilities:'服务状态',
};
function activity(row:Log){
  if(row.category==='error'||(row.status||0)>=400)return formatError({code:row.code,status:row.status}).message;
  if(row.category==='login')return /logout|signout/i.test(row.action)?'退出登录':'账号登录';
  const parts=row.action.match(/^(GET|POST|PUT|DELETE|PATCH)\s+\/(?:api\/v1\/)?([a-z-]+)(?:\/|$)/i);
  if(parts&&Object.hasOwn(areas,parts[2]))return operations[parts[1].toUpperCase()]+areas[parts[2]];
  return /[\u3400-\u9fff]/.test(row.action)?row.action:row.source==='run'?'处理运行任务':sources[row.source]||'工作空间操作';
}
export default function WorkspaceLogs() {
  const {session}=useSession();
  const [category,setCategory]=useState<Category>('all');
  const [page,setPage]=useState(1);
  const [reference,setReference]=useState('');
  const [refresh,setRefresh]=useState(0);
  const [result,setResult]=useState<Result>(empty);
  const [error,setError]=useState<FormattedError>();
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    const epoch=currentIdentityEpoch();
    const current=()=>!controller.signal.aborted&&epoch===currentIdentityEpoch();
    const query=new URLSearchParams({category,page:String(page),reference});
    setLoading(true);setError(undefined);setResult(empty);
    void request<Result>('/workspace-logs?'+query,{signal:controller.signal}).then(
      value=>{if(current())setResult(value);},
      failure=>{if(current())setError(formatError(failure));},
    ).finally(()=>{if(current())setLoading(false);});
    return()=>controller.abort();
  },[category,page,reference,refresh]);
  return <>
    <PageTitle eyebrow="ADMIN" title="系统日志" description="遇到报错时，把提示里的查询编号粘贴到这里。展开一行可查看当时的操作和原始编号。"/>
    <section className="panel">
      <Tabs activeKey={category} items={Object.entries(categories).map(([key,label])=>({key,label}))}
        onChange={key=>{setCategory(key as Category);setPage(1);}}/>
      <Space wrap>
        <Input.Search aria-label="查询编号或错误代码" placeholder="查询编号、运行编号或错误代码"
          allowClear enterButton="查询" maxLength={100}
          onSearch={value=>{setReference(value.trim());setPage(1);setRefresh(n=>n+1);}}/>
        <Button onClick={()=>setRefresh(n=>n+1)}>刷新</Button>
      </Space>
      <ErrorBanner error={error}/>{!!error&&<Button onClick={()=>setRefresh(n=>n+1)}>重新读取日志</Button>}
<Table<Log> className="yai-system-log" rowKey="id" loading={loading} dataSource={result.items} pagination={false}
        locale={{emptyText:error?'暂时无法读取日志':'暂无匹配日志'}} scroll={{x:810}} size="middle" tableLayout="fixed"
        expandable={{
          expandedRowRender: row => {
            const ref=row.request_id||row.run_id||row.id;
            return <dl className="yai-log-details">
              <dt>说明</dt><dd>{activity(row)}</dd>
              {row.run_id&&canOpenPage(session.user,'runs')&&<><dt>相关任务</dt><dd>
                <Button type="link" href={runHref(undefined,row.run_id)}>查看这次运行</Button>
              </dd></>}
              <dt>操作者</dt><dd>{row.actor||'—'}</dd>
              <dt>来源</dt><dd>{sources[row.source]||row.source}</dd>
              <dt>事件</dt><dd>{row.action}</dd>
              <dt>HTTP 状态</dt><dd>{row.status||'—'}</dd>
              <dt>错误代码</dt><dd>{row.code||'—'}</dd>
              <dt>查询编号</dt><dd><Typography.Text copyable={{text:ref}}>{ref}</Typography.Text></dd>
            </dl>;
          },
        }}
        columns={[
          {title:'时间',width:180,dataIndex:'created_at',render:time},
          {title:'类型',width:108,key:'category',render:(_,row)=><Tag color={row.category==='error'||(row.status??0)>=400?'error':undefined}>{categories[row.category]}</Tag>},
          {title:'事件与提示',dataIndex:'action',ellipsis:true,render:(_,row)=><span title={activity(row)}>{activity(row)}</span>},
          {title:'状态',width:105,dataIndex:'status',render:(value,row)=>row.category==='error'||value>=400?'未完成':value===202?'已受理':value>=200&&value<300?'已完成':value>=300&&value<400?'已跳转':'已记录'},
          {title:'查询编号',width:158,key:'reference',render:(_,row)=>{
            const value=row.request_id||row.run_id||row.id;
            return <Typography.Text title={value} copyable={{text:value}}>{value.length>12?value.slice(0,10)+'…':value}</Typography.Text>;
          }},
        ]}/>
      <Space wrap>
        <Button disabled={loading||page===1} onClick={()=>setPage(n=>n-1)}>上一页</Button>
        <span>第 {page} 页</span>
        <Button disabled={loading||!result.has_more} onClick={()=>setPage(n=>n+1)}>下一页</Button>
      </Space>
    </section>
  </>;
}
