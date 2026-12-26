'use client';
import {useEffect,useMemo,useState} from 'react';
import {App,Button,Input,Select,Space,Tag} from 'antd';
import {formatError,type FormattedError} from '@/lib/errors';
import {canOpenPage} from '@/lib/permissions';
import {useSession} from './auth-gate';
import {Json,request} from '@/lib/api';
import {ErrorBanner,PageTitle} from './shared';
import styles from './api-documentation.module.css';

export default function ApiDocumentation(){
 const {message}=App.useApp();
 const {session}=useSession();
 const [retry,setRetry]=useState(0);
 const [document,setDocument]=useState<Json>(),[error,setError]=useState<string|FormattedError>(''),[loading,setLoading]=useState(true);
 const [search,setSearch]=useState(''),[group,setGroup]=useState('all'),[selected,setSelected]=useState('');
 useEffect(()=>{setError('');setLoading(true);const controller=new AbortController();let active=true;
  request('/api-documentation',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])}).then(value=>{if(active){setDocument(value);const query=new URLSearchParams(window.location.search).get('operation');setSelected(value.items.some((item:Json)=>item.id===query)?query!:value.items[0]?.id||'');}}).catch(error=>{if(active)setError(formatError(error));}).finally(()=>{if(active)setLoading(false);});
  const clear=()=>{active=false;controller.abort();setDocument(undefined);setSelected('');setError('权限已变化，请重新进入接口文档。');setLoading(false);};
  const events=['zhangpu:session-expired','zhangpu:permissions-changed','zhangpu:data-policy-changed'];events.forEach(name=>window.addEventListener(name,clear));
  return()=>{active=false;controller.abort();events.forEach(name=>window.removeEventListener(name,clear));};
 },[retry]);
 const items=useMemo(()=>(document?.items||[]).filter((item:Json)=>(group==='all'||item.group===group)&&`${item.method} ${item.path} ${item.purpose}`.toLowerCase().includes(search.trim().toLowerCase())),[document,group,search]);
 const current=items.find((item:Json)=>item.id===selected)||items[0];
 function documentationLink(item:Json){
   const url=new URL(window.location.pathname,window.location.origin);
   url.searchParams.set('page','api-docs');
   url.searchParams.set('operation',item.id);
   return url.href;
 }
 async function copy(text:string){try{await navigator.clipboard.writeText(text);message.success('已复制');}catch{message.error('复制失败，请手动选择文本复制');}}
 function choose(item:Json){
   setSelected(item.id);
   window.history.replaceState(window.history.state,'',documentationLink(item));
   window.dispatchEvent(new CustomEvent('zhangpu:navigation',{detail:{replace:true,filters:true}}));
 }
 function schema(value:Json):Json{return value?.$ref?document?.schemas?.[value.$ref.split('/').pop()]||value:value||{};}
 function fields(value:Json){const resolved=schema(value);return resolved.properties?<div className={styles.tableWrap}><table><thead><tr><th>字段</th><th>类型</th><th>必填</th><th>说明与约束</th></tr></thead><tbody>{Object.entries(resolved.properties).map(([name,raw])=>{const field=schema(raw as Json);return <tr key={name}><td><code>{name}</code></td><td>{field.type||field.anyOf?.map((v:Json)=>schema(v).type||'object').join(' / ')||'object'}</td><td>{resolved.required?.includes(name)?'是':'否'}</td><td>{field.description||field.title||'—'}{field.enum&&`；枚举：${field.enum.join('、')}`}{field.minimum!==undefined&&`；最小值：${field.minimum}`}{field.maximum!==undefined&&`；最大值：${field.maximum}`}<details><summary>完整结构</summary><pre>{JSON.stringify(field,null,2)}</pre></details></td></tr>;})}</tbody></table></div>:<pre>{JSON.stringify(resolved,null,2)}</pre>;}
 return <><PageTitle eyebrow="API REFERENCE" title="接口文档" description="先搜索要做的事，例如“上传”或“查询”。选择接口后，可以复制链接和示例给负责接入的同事。"/>
 <ErrorBanner error={error}/>{error&&<Button onClick={()=>setRetry(value=>value+1)}>重新读取接口文档</Button>}
 <section className="panel"><Space wrap>
   <span>阅读文档不会开通操作权限。对接外部系统时，需要先发布项目的 API 版本，再给密钥授权。</span>
   {canOpenPage(session.user,'agents')&&<Button href="?page=agents">选择项目</Button>}
   {canOpenPage(session.user,'platform-access')&&<Button href="?page=platform-access">管理平台密钥</Button>}
 </Space><details><summary>使用示例前要替换哪些内容？</summary>
   <p>把 <code>YAI_BASE_URL</code> 换成服务地址，末尾不要加斜杠。再把所有 <code>&lt;填写值&gt;</code> 换成实际内容。</p>
   <p>平台 API 使用短令牌，应用 API 使用应用密钥，模型管理 API 使用登录会话。请勿把真实密钥写进文档或截图。</p>
   <p>管理员可以通过“角色与权限”分别开通三类文档的阅读权限。</p></details><details><summary>调用顺序与凭据说明</summary><ol><li>平台 API：在“平台 API 与空间”创建授权凭据，通过 POST /api/platform/v1/token 换取短令牌，再调用获准的空间与资源接口。</li><li>应用 API：先发布智能体或工作流，再在对应应用的 API 调用配置中获取客户端密钥、版本和参数定义。</li><li>模型管理 API：先登录控制台，通过 /api/v1/auth/csrf 获取 CSRF 值；curl 使用自己的登录 Cookie 文件。不会把当前会话或真实密钥写进本文档。</li><li>修改接口若要求 If-Match，先读取并取得 ETag。执行接口返回 202 时查询同一个任务；结果不明时不要自动重试。</li></ol></details></section>
 {loading?<p role="status">正在读取接口文档…</p>:document&&<div className={styles.layout}>
  <aside className={`panel ${styles.directory}`}><Input.Search allowClear aria-label="搜索接口" placeholder="搜索地址、方法或功能" value={search} onChange={e=>setSearch(e.target.value)}/><Select aria-label="文档范围" value={group} onChange={setGroup} options={[{value:'all',label:'全部已授权文档'},...document.groups.map((item:Json)=>({value:item.id,label:item.name}))]}/><p>{items.length} 个接口</p>
    {(search||group!=='all')&&<Button size="small" onClick={()=>{setSearch('');setGroup('all');}}>清除筛选</Button>}<nav aria-label="接口目录">{items.map((item:Json)=><button key={item.id} type="button" aria-current={current?.id===item.id?'page':undefined} onClick={()=>choose(item)}><span><Tag>{item.method}</Tag>{item.purpose}</span><code>{item.path}</code></button>)}</nav></aside>
  <article className={`panel ${styles.detail}`}>{current?<><Space wrap><Tag color={current.method==='GET'?'blue':'orange'}>{current.method}</Tag><h2>{current.purpose}</h2><Button onClick={()=>void copy(documentationLink(current))}>复制文档链接</Button></Space>
   <h3>接口地址</h3><pre>{current.method} {current.path}</pre><h3>作用</h3><p>{current.purpose}</p>{current.description&&<p>{current.description}</p>}
   <h3>权限与认证</h3><p>{current.authorization}</p><h3>调用逻辑</h3><ol>{current.logic.map((line:string,i:number)=><li key={i}>{line}</li>)}</ol>
   <h3>请求参数</h3>{current.parameters.length?<div className={styles.tableWrap}><table><thead><tr><th>名称</th><th>位置</th><th>必填</th><th>说明</th></tr></thead><tbody>{current.parameters.map((p:Json)=><tr key={`${p.in}:${p.name}`}><td><code>{p.name}</code></td><td>{p.in}</td><td>{p.required?'是':'否'}</td><td>{p.description||schema(p.schema).title||'见类型约束'}<pre>{JSON.stringify(schema(p.schema),null,2)}</pre></td></tr>)}</tbody></table></div>:<p>无额外路径、查询或头参数。</p>}
   {Object.entries(current.request_body).map(([type,body])=><section key={type}><h4>请求体 · {type}</h4>{fields((body as Json).schema)}</section>)}
   <h3>响应与错误</h3>{Object.entries(current.responses).map(([status,response])=><details key={status}><summary>{status} · {(response as Json).description}</summary>{Object.entries((response as Json).content||{}).map(([type,body])=><section key={type}><h4>{type}</h4>{fields((body as Json).schema)}</section>)}</details>)}<p>401：认证失败；403：权限不足；409/412：状态或版本冲突；422：参数无效。保留响应中的 request_id，便于管理员查询日志。</p>
   <h3>curl 示例</h3><Button onClick={()=>void copy(current.curl)}>复制 curl</Button><pre tabIndex={0}>{current.curl}</pre><p>示例只展示调用方式，不会在浏览器中发送业务请求。</p>
  </>:<p>{search||group!=='all'?'没有匹配的接口，试试其他词或清除筛选。':'当前账号没有可查看的接口，请联系管理员。'}</p>}</article>
 </div>}</>;
}
