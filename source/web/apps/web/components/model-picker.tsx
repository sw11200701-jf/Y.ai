'use client';
import {useEffect,useRef,useState} from 'react';
import {Alert,Button,Select,Tag} from 'antd';
import {currentIdentityEpoch} from '@/lib/api';
import {errorMessage} from '@/lib/errors';
import {modelCatalog,reasoningProfileNames,type ModelChoice} from '@/lib/model-catalog';
export default function ModelPicker({value,version,onChange,onResolved,canManage=false,onManage,disabled=false}:{value?:string;version?:string;onChange:(model:ModelChoice)=>void;onResolved?:(model:ModelChoice|undefined)=>void;canManage?:boolean;onManage?:()=>void;disabled?:boolean}){
 const [items,setItems]=useState<ModelChoice[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);const generation=useRef(0);const resolve=useRef(onResolved);resolve.current=onResolved;
 useEffect(()=>{const changed=()=>setAttempt(n=>n+1);window.addEventListener('zhangpu:model-catalog-changed',changed);return()=>window.removeEventListener('zhangpu:model-catalog-changed',changed);},[]);
 useEffect(()=>{const id=++generation.current,epoch=currentIdentityEpoch();setLoading(true);setError('');void modelCatalog().then(data=>{if(id===generation.current&&epoch===currentIdentityEpoch())setItems(data);}).catch(e=>{if(id===generation.current&&epoch===currentIdentityEpoch()){setItems([]);setError(errorMessage(e));}}).finally(()=>{if(id===generation.current&&epoch===currentIdentityEpoch())setLoading(false);});return()=>{generation.current++;};},[attempt]);
 const selected=items.find(m=>m.id===value);
 useEffect(()=>{resolve.current?.(loading||error?undefined:selected);},[selected,loading,error]);
 const groups=[...new Set(items.map(m=>m.provider_name))].map(name=>({label:name,options:items.filter(m=>m.provider_name===name).map(m=>({value:m.id,label:`${name} · ${m.name}`}))}));
 return <div className="model-picker"><Select aria-label="选择模型" showSearch optionFilterProp="label" loading={loading} disabled={disabled||loading||Boolean(error)} value={value||undefined} placeholder="搜索平台或模型" options={[...(value&&!selected?[{label:'已保存的模型（暂不可用）',value}]:[]),...groups]} onChange={id=>{const m=items.find(m=>m.id===id);if(m)onChange(m);}} style={{width:'100%'}}/>
 {loading?<small>正在读取可用模型…</small>:error?<Alert type="error" message="模型目录加载失败" description={error} action={<Button size="small" onClick={()=>setAttempt(n=>n+1)}>重试</Button>}/>:!items.length?<div className="model-empty">当前账号还没有可用模型。
      {canManage&&onManage?<Button type="link" size="small" href="?page=models" target="_blank" rel="noopener noreferrer">前往模型管理（新标签页）</Button>:<span>请联系管理员开通模型使用权限。</span>}
      <Button type="link" size="small" onClick={()=>setAttempt(n=>n+1)}>刷新可用模型</Button>
    </div>:null}
 {!loading&&!error&&value&&!selected&&<Alert type="warning" message="原模型已停用、移除或不在你的使用范围内。设置已保留，可以重新选择模型。" action={<Button size="small" onClick={()=>setAttempt(n=>n+1)}>重新检查</Button>}/>}
 {selected&&<div className="model-capabilities"><Tag>{selected.source==='legacy_file'?'旧配置兼容':'文本对话'}</Tag>{selected.capabilities.json_schema&&<Tag>结构化输出</Tag>}{selected.deepseek_tool_rounds&&<Tag>{selected.capabilities.reasoning_profile?.mode==='disabled'?'工具调用':'思考与工具调用'}</Tag>}{selected.capabilities.reasoning_profile?<Tag>{reasoningProfileNames[selected.capabilities.reasoning_profile.profile_id]} · {selected.capabilities.reasoning_profile.model_revision} · 管理员声明</Tag>:null}{selected.capabilities.vision_profile?<Tag>本次消息图片 · {selected.capabilities.vision_profile.model_revision} · 管理员声明</Tag>:null}<small>上下文上限 {selected.context_window} · 最多输出 {selected.max_output_tokens} 个令牌</small></div>}
 {selected&&version&&version!==selected.config_version&&<Alert type="warning" message="平台有更新，项目仍保留之前保存的版本。请核对后决定是否切换。" action={<Button size="small" disabled={disabled} onClick={()=>onChange(selected)}>切换到新版本</Button>}/>}
 </div>;
}
