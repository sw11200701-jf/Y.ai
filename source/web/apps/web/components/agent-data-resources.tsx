'use client';
import {useEffect,useRef,useState} from 'react';
import {Button,Checkbox,Select,Space} from 'antd';
import {Json,list} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {ErrorBanner} from './shared';
export default function AgentDataResources({value,onChange}:{value:Json[];onChange:(value:Json[])=>void}){
 const [databases,setDatabases]=useState<Json[]>([]);const [tables,setTables]=useState<Json[]>([]);const [versions,setVersions]=useState<Record<string,Json[]>>({});const [error,setError]=useState<string|FormattedError>('');const [database,setDatabase]=useState<string>();const generation=useRef(0);
 const [names,setNames]=useState<Record<string,string>>({});
 const [attempt,setAttempt]=useState(0);
 const [loading,setLoading]=useState(false);
 useEffect(()=>{let stale=false;setError('');setLoading(true);void list('/databases').then(result=>{if(!stale)setDatabases(result);}).catch(e=>{if(!stale)setError(formatError(e));}).finally(()=>{if(!stale)setLoading(false);});return()=>{stale=true;};},[attempt]);
 useEffect(()=>{const id=++generation.current;setTables([]);if(!database)return;setError('');void list(`/databases/${database}/tables`).then(async result=>{if(id!==generation.current)return;setTables(result);
        setNames(current=>({...current,...Object.fromEntries(result.map(t=>[t.id,t.name]))}));
        const outcomes=await Promise.allSettled(result.map(async t=>[t.id,await list(`/database/tables/${t.id}/versions`)] as const));if(id===generation.current){
          setVersions(prev=>({...prev,...Object.fromEntries(outcomes.flatMap((r,i)=>r.status==='fulfilled'?[r.value]:[[result[i].id,[]] as const]))}));
          if(outcomes.some(r=>r.status==='rejected'))setError('有些表的历史版本还没读到。先刷新列表，原来固定的版本会保留。');
        }}).catch(e=>{if(id===generation.current)setError(formatError(e));});return()=>{generation.current++;};},[database,attempt]);
 function add(kind:string,resource_id:string){if(value.some(r=>r.kind===kind&&r.resource_id===resource_id))return;onChange([...value,{kind,resource_id,enabled:true}]);}
 return <><ErrorBanner error={error}/><p className="hint">先选数据库，再添加需要的表。只有确实需要所有表时才添加整个数据库。使用者原有的数据权限仍然生效。</p><div className="toolbar"><Select showSearch optionFilterProp="label" loading={loading} notFoundContent="暂时没有可选的数据库" aria-label="选择AI数据库范围" placeholder="选择数据库" value={database} options={databases.map(d=>({value:d.id,label:d.name}))} onChange={setDatabase}/><Button disabled={!database||databases.find(d=>d.id===database)?.restricted} onClick={()=>database&&add('database',database)}>添加整个数据库范围</Button><Select showSearch optionFilterProp="label" disabled={!database} notFoundContent="这个库里还没有可选的数据表" aria-label="添加AI具体数据表" placeholder="添加指定表" value={undefined} options={tables.map(t=>({value:t.id,label:t.name}))} onChange={id=>add('data_table',String(id))} /><Button onClick={()=>setAttempt(v=>v+1)} loading={loading}>刷新列表</Button></div>{value.map((r,i)=><div className="tool-binding-card" key={`${r.kind}:${r.resource_id}`}><Space wrap><strong title={r.resource_id}>{r.kind==='database'?(databases.find(d=>d.id===r.resource_id)?.name||'已选数据库'):(names[r.resource_id]||r.table_name||r.name||'已选数据表 '+(i+1))}</strong><Checkbox checked={r.enabled!==false} onChange={e=>onChange(value.map((item,n)=>n===i?{...item,enabled:e.target.checked}:item))}>启用</Checkbox>{r.kind==='data_table'&&<Select aria-label={`表${i+1}固定版本`} allowClear value={r.version_id||undefined} placeholder="当前发布版本" options={[...(r.version_id&&!(versions[r.resource_id]||[]).some(v=>v.status==='published'&&v.id===r.version_id)?[{value:r.version_id,label:'已固定的版本',disabled:true}]:[]),...(versions[r.resource_id]||[]).filter(v=>v.status==='published').map((v,n)=>({value:v.id,label:`固定版本 ${v.version||n+1}`}))]} onChange={version_id=>onChange(value.map((item,n)=>n===i?{...item,version_id:version_id||null}:item))}/>}<Button danger onClick={()=>onChange(value.filter((_,n)=>n!==i))}>移除范围</Button></Space></div>)}</>;
}
