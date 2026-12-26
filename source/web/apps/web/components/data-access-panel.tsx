'use client';
import {useEffect,useRef,useState} from 'react';
import {Button,ConfigProvider,Checkbox,Collapse,Empty,Input,Select,Space,Tag} from 'antd';
import {Json,request,send} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {dataGrantView} from '@/lib/data-grant-view';
import {useSession} from './auth-gate';
import {canOpenPage} from '@/lib/permissions';
import {useDraftDialog} from './form-guide';
type Directory={users:Json[];roles:Json[]};
function choices(items:Json[],selected:string){
  const options=items.map(item=>({
    value:item.id,
    label:item.display_name&&item.username&&item.display_name!==item.username?
      item.display_name+'（'+item.username+'）':item.display_name||item.name||item.username||item.id,
  }));
  if(selected&&!options.some(item=>item.value===selected)){
    options.push({value:selected,label:'已有授权（不在当前名单内） · '+selected});
  }
  return options;
}
import {ErrorBanner} from './shared';
const actions=[{value:'use',label:'使用'},{value:'maintain',label:'维护'},{value:'manage',label:'管理'},{value:'download_original',label:'下载原件'},{value:'export_detail',label:'导出明细'}];
const presets:Record<string,string[]>={use:['use'],maintain:['use','maintain'],manage:['use','maintain','manage']};
const blank=():Json=>({subject_type:'user',subject_id:'',effect:'allow',actions:['use'],row_scope:{template:'all',field:null,ids:[]},columns:{allow:null,hide:[],mask:{}},delegable_actions:[]});
export default function DataAccessPanel({kind,resourceId,subjects,fields=[],defaultSubject,onDirtyChange,disabled=false}:{kind:string;resourceId:string;subjects?:{users:Json[];roles:Json[]};fields?:string[];defaultSubject?:{subject_type:string;subject_id:string};onDirtyChange?:(dirty:boolean)=>void;disabled?:boolean}){
 const [metadata,setMetadata]=useState<Json>();const [rules,setRules]=useState<Json[]>([]);const [error,setError]=useState<string|FormattedError>('');const [busy,setBusy]=useState(false);const generation=useRef(0);
 const {session}=useSession();
 const [directory,setDirectory]=useState<Directory>();
 const [directoryError,setDirectoryError]=useState<FormattedError>();
 const [attempt,retry]=useState(0);
 const draft=useDraftDialog(!!metadata,busy,'数据授权',()=>{});
 const directoryAllowed=!!metadata&&!subjects&&canOpenPage(session.user,'agents');
 const people=subjects||directory;
 const pending=directoryAllowed&&!directory&&!directoryError;
 useEffect(()=>{
   setDirectory(undefined);
   setDirectoryError(undefined);
   if(!directoryAllowed)return;
   const controller=new AbortController();
   void request<Directory>('/agents/publication-audience',{signal:controller.signal}).then(value=>{
     if(!controller.signal.aborted)setDirectory({users:value.users,roles:value.roles});
   }).catch(e=>{if(!controller.signal.aborted)setDirectoryError(formatError(e));});
   return()=>controller.abort();
 },[directoryAllowed,attempt,kind,resourceId]);
 function modified(){draft.mark();onDirtyChange?.(true);}

 useEffect(()=>{const id=++generation.current;setMetadata(undefined);setRules([]);setError('');void request(`/data-access/${encodeURIComponent(kind)}/${encodeURIComponent(resourceId)}`).then(result=>{if(id===generation.current){const view=dataGrantView(result);setMetadata(view.metadata);setRules(view.rules);draft.saved();onDirtyChange?.(false);}}).catch(e=>{if(id===generation.current)setError(formatError(e));});return()=>{generation.current++;};},[kind,resourceId]);
 function edit(index:number,value:Json){modified();setRules(items=>items.map((r,i)=>i===index?{...r,...value}:r));}
 async function save(){if(busy)return;if(disabled){setError('权限资料尚未重新读取，当前修改不能提交。');return;}if(rules.some(r=>!r.subject_id?.trim())){setError('第'+(rules.findIndex(r=>!r.subject_id?.trim())+1)+'条授权还没有指定账号或角色，请补充后再保存。');return;}setBusy(true);setError('');try{const grants=rules.map(({subject_type,subject_id,effect,actions,row_scope,columns,delegable_actions})=>({subject_type,subject_id,effect,actions,row_scope,columns,delegable_actions}));const result=await send(`/data-access/${kind}/${resourceId}`,{grants},'PUT');const view=dataGrantView(result);setMetadata(view.metadata);setRules(view.rules);draft.saved();onDirtyChange?.(false);window.dispatchEvent(new CustomEvent('zhangpu:data-policy-changed',{detail:'grant'}));}catch(e){setError(formatError(e));}finally{setBusy(false);}}
 return <section className="data-access-panel"><ConfigProvider componentDisabled={busy||disabled}><ErrorBanner error={error}/><h2>数据访问授权</h2><p className="hint">选择账号或角色，再选择允许的操作。只需查询就选“使用”，需要更新内容选“维护”，需要给他人授权选“管理”。下载原件和导出明细要单独勾选。</p>{metadata&&<><p className="hint">资料默认仅自己可用，下级资料会继承上级限制。给角色授权会影响该角色的所有成员。最后请点“保存数据授权”。</p>
      {directoryError&&<><ErrorBanner error={directoryError}/><Button onClick={()=>retry(value=>value+1)}>重新读取账号和角色</Button></>}
      {!people&&!pending&&<p className="hint">暂时没有可用名单。可向管理员索取账号或角色的内部编号，确认无误后再填写。</p>}{metadata.legacy_grants_preserved&&<p className="hint">历史授权由服务保留；此处保存不会删除或扩大旧规则。</p>}{!rules.length&&<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未添加独立授权规则"/>}{rules.map((r,i)=>{const candidates=r.subject_type==='user'?people?.users:people?.roles;const preset=Object.keys(presets).find(k=>presets[k].every(a=>r.actions.includes(a))&&r.actions.filter((a:string)=>['use','maintain','manage'].includes(a)).length===presets[k].length);return <article className="access-rule" key={i}><h3>第 {i+1} 条授权</h3><div className="toolbar"><Select aria-label={`授权${i+1}主体类型`} value={r.subject_type} options={[{value:'user',label:'账号'},{value:'role',label:'角色'}]} onChange={subject_type=>edit(i,{subject_type,subject_id:''})}/>{candidates||pending?<Select loading={pending} disabled={pending} style={{minWidth:190}} aria-label={`授权${i+1}账号或角色`} showSearch optionFilterProp="label" placeholder="选择账号或角色" value={r.subject_id||undefined} options={choices(candidates||[],r.subject_id)} notFoundContent="没有找到，试试其他名称"  onChange={subject_id=>edit(i,{subject_id})}/>:<Input aria-label={`授权${i+1}主体标识`} placeholder="填写账号或角色编号" value={r.subject_id} onChange={e=>edit(i,{subject_id:e.target.value})}/>}<Select aria-label={`授权${i+1}规则效果`} value={r.effect} options={[{value:'allow',label:'允许'},{value:'restrict',label:'仅收窄已有权限'},{value:'deny',label:'拒绝'}]} onChange={effect=>edit(i,{effect})}/><Select aria-label={`授权${i+1}预设`} placeholder="自定义动作" value={preset} options={[{value:'use',label:'使用'},{value:'maintain',label:'维护'},{value:'manage',label:'管理'}]} onChange={preset=>edit(i,{actions:[...presets[preset],...r.actions.filter((a:string)=>['download_original','export_detail'].includes(a))]})}/><Button danger disabled={busy||disabled} onClick={()=>{modified();setRules(v=>v.filter((_,n)=>n!==i));}}>移除规则</Button></div><Checkbox.Group value={r.actions.filter((a:string)=>['download_original','export_detail'].includes(a))} options={actions.slice(3)} onChange={values=>edit(i,{actions:[...r.actions.filter((a:string)=>!['download_original','export_detail'].includes(a)),...values]})}/>
 <Collapse ghost items={[{key:'advanced',label:'更多限制（可选） · 可见数据、隐藏列和转授权',children:<><p className="hint">“仅收窄已有权限”只能减少已经开放的内容。身份和部门以账号资料为准，上级限制仍然有效。</p><div className="toolbar"><Select aria-label={`授权${i+1}行范围`} value={r.row_scope.template} options={[{value:'all',label:'全部授权行'},{value:'self',label:'仅本人'},{value:'department',label:'本人部门'},{value:'companies',label:'指定公司'},{value:'departments',label:'指定部门'}]} onChange={template=>edit(i,{row_scope:{template,field:null,ids:[]}})}/>{r.row_scope.template!=='all'&&<Input aria-label={`授权${i+1}范围字段`} placeholder="范围字段，留空使用默认字段" value={r.row_scope.field||''} onChange={e=>edit(i,{row_scope:{...r.row_scope,field:e.target.value||null}})}/>} {['companies','departments'].includes(r.row_scope.template)&&<Select mode="tags" aria-label={`授权${i+1}公司或部门`} placeholder="指定公司或部门标识" value={r.row_scope.ids} onChange={ids=>edit(i,{row_scope:{...r.row_scope,ids}})}/>}</div>
 <label>隐藏字段<Select mode="tags" style={{width:'100%'}} value={r.columns.hide} options={fields.map(value=>({value}))} onChange={hide=>edit(i,{columns:{...r.columns,hide}})}/></label><label>仅允许以下字段（留空继承）<Select mode="tags" style={{width:'100%'}} value={r.columns.allow||[]} options={fields.map(value=>({value}))} onChange={allow=>edit(i,{columns:{...r.columns,allow:allow.length?allow:null}})}/></label><label>脱敏字段</label>{Object.entries(r.columns.mask||{}).map(([field,mode])=><Space key={field}><span>{field}</span><Select value={mode} options={[{value:'redact',label:'完全遮盖'},{value:'last4',label:'仅显示末4位'}]} onChange={value=>edit(i,{columns:{...r.columns,mask:{...r.columns.mask,[field]:value}}})}/><Button onClick={()=>{const mask={...r.columns.mask};delete mask[field];edit(i,{columns:{...r.columns,mask}});}}>移除脱敏</Button></Space>)}<Select placeholder="添加脱敏字段" style={{width:'100%'}} value={undefined} options={fields.filter(f=>!r.columns.mask?.[f]).map(value=>({value}))} onChange={field=>edit(i,{columns:{...r.columns,mask:{...r.columns.mask,[String(field)]:'redact'}}})}/><label>允许继续委派的动作<Checkbox.Group value={r.delegable_actions} options={actions} onChange={delegable_actions=>edit(i,{delegable_actions})}/></label></>}]} /></article>;})}<Space wrap><Button disabled={busy||disabled} onClick={()=>{modified();setRules(v=>[...v,{...blank(),...defaultSubject}]);}}>添加账号或角色授权</Button><Button type="primary" disabled={disabled||pending} loading={busy} onClick={()=>void save()}>保存数据授权</Button></Space></>}</ConfigProvider></section>;
}
