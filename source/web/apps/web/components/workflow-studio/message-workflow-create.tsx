'use client';
import { Button, Select } from 'antd';
import { useState } from 'react';
import { messageKinds } from '@/lib/workflow/messages';
import { newMessageWorkflow } from '@/lib/workflow/message-workflow';
import type { MessageKind, NodeRegistry, WorkflowDefinition } from '@/lib/workflow/types';
export function MessageWorkflowCreate({registry,disabled,onCreate}:{registry:NodeRegistry|null;disabled?:boolean;onCreate:(workflow:WorkflowDefinition)=>void}) {
 const [kind,setKind]=useState<MessageKind>('text'),[error,setError]=useState('');
 const available=(type:MessageKind)=>registry?.items.some(node=>node.type===`trigger_${type}`&&node.status==='supported');
 const output=registry?.items.some(node=>node.type==='output'&&node.status!=='unavailable');
 return <div className="message-entry"><label>消息入口</label>
   <Select aria-label="新消息工作流类型" disabled={disabled||!registry} value={kind}
     onChange={value=>{setKind(value);setError('');}}
     options={messageKinds.map(item=>({value:item.type,disabled:!available(item.type),label:item.label+(!available(item.type)?'（未开放）':'')}))}/>
   <Button disabled={disabled||!available(kind)||!output} onClick={()=>{try{if(!registry)throw Error('能力目录尚未连接');onCreate(newMessageWorkflow(registry,kind));}catch(error){setError((error as Error).message);}}}>新建消息工作流</Button>{error&&<p role="alert">{error}</p>}</div>;
}
