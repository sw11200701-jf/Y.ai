 'use client';
import {useDraftDialog} from './form-guide';
function checkTiming(row:Json){
  const total=row.absolute_seconds/60,idle=row.idle_seconds/60;
  if(!Number.isFinite(total)||total<15||total>43200)return '最长登录时长请填 15 至 43200 分钟。';
  if(!Number.isFinite(idle)||idle<5||idle>10080)return '空闲时长请填 5 至 10080 分钟。';
  return idle>total?'空闲时长不能超过最长登录时长。':'';
}
import {useEffect,useState} from 'react';
import {Button,InputNumber,Popconfirm,Space,Table} from 'antd';
import {request,send,type Json} from '@/lib/api';
import {ErrorBanner} from './shared';
import {errorMessage} from '@/lib/errors';
export default function SessionPolicies(){const [rows,setRows]=useState<Json[]>([]),[draft,setDraft]=useState<Record<string,Json>>({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useDraftDialog(true,!!busy,'登录时长',()=>{},()=>Object.keys(draft).length>0);
 function minutes(row:Json,field:string,min:number,max:number,title:string){
   const value=(draft[row.role_id]||row)[field];
   return <Space>
     <InputNumber aria-label={row.role_name+title} min={min} max={max} precision={0} disabled={!!busy}
       value={value==null?null:value/60}
       onChange={v=>{
         setNotice('');setError('');
         setDraft(state=>{
           const next:Record<string,Json>={...state,[row.role_id]:{...(state[row.role_id]||row),[field]:v==null?null:Number(v)*60}};
           if(next[row.role_id].idle_seconds===row.idle_seconds&&next[row.role_id].absolute_seconds===row.absolute_seconds)delete next[row.role_id];
           return next;
         });
       }}/>分钟
   </Space>;
 }
 async function load(){const value=await request<{items:Json[]}>('/auth/session-policies');setRows(value.items);}useEffect(()=>{load().catch(e=>setError(errorMessage(e)));},[]);async function save(row:Json){setBusy(row.role_id);setError('');setNotice('');try{const value=draft[row.role_id];if(!value||checkTiming(value))return;await send('/auth/session-policies/'+row.role_id,{absolute_seconds:value.absolute_seconds,idle_seconds:value.idle_seconds,expected_revision:row.revision},'PUT');await load();setDraft(d=>{const next={...d};delete next[row.role_id];return next;});setNotice('登录规则已保存');}catch(e){setError(errorMessage(e));}finally{setBusy('');}}return <section className="panel"><h2>登录有效期</h2><p className="hint">最长登录时长从登录时开始计算。连续未使用达到空闲期限，也需要重新登录。账号启用状态在「账号与登录」管理。</p><ErrorBanner error={error}/>{notice&&<p role="status">{notice}</p>}<Table scroll={{x:690}} rowKey="role_id" dataSource={rows} pagination={false} columns={[{title:'角色',dataIndex:'role_name'},{title:'最长登录时长',render:(_,row)=>row.persistent?'长期有效':minutes(row,'absolute_seconds',15,43200,'最长登录时长')},{title:'空闲后退出',render:(_,row)=>row.persistent?'不按空闲时间退出':minutes(row,'idle_seconds',5,10080,'空闲后退出时间')},{title:'操作',render:(_,row)=>!row.persistent&&<Space wrap>{draft[row.role_id]&&checkTiming(draft[row.role_id])&&<span role="alert">{checkTiming(draft[row.role_id])}</span>}
      <Popconfirm title="立即对这个角色应用新规则？" description="超过新时限的成员需要重新登录。" okText="保存" cancelText="取消" onConfirm={()=>save(row)}><Button disabled={!draft[row.role_id]||!!checkTiming(draft[row.role_id])||!!busy} loading={busy===row.role_id}>保存</Button></Popconfirm>{draft[row.role_id]&&<Button disabled={!!busy} onClick={()=>{setError('');setDraft(values=>{const next={...values};delete next[row.role_id];return next;});}}>撤销修改</Button>}</Space>}]} /></section>;}
