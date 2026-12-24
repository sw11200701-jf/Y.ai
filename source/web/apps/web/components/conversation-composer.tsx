'use client';
import {useState, type ReactNode} from 'react';
import {Alert, Button, Select} from 'antd';
import type {Json} from '@/lib/api';
import {conversationInputs, supplementalFields} from '@/lib/conversation-inputs';
import type {MessageDraft} from '@/lib/workflow/types';
import ChatComposer from './chat-composer';
import {ParameterValue} from './agent-parameter-editor';

type Props={
  identityKey:string; schema?:Json; options?:ReactNode; disabled:boolean; busy:boolean;
  execute:(draft:MessageDraft,inputs:Json)=>Promise<boolean>;
};

export default function ConversationComposer({identityKey,schema,options,disabled,busy,execute}:Props) {
  const [text,setText]=useState('');
  const [manual,setManual]=useState<Json>({});
  const [asked,setAsked]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [attachmentIssue,setAttachmentIssue]=useState('');
  const fields=supplementalFields(schema);
  const {values,issues}=conversationInputs(schema,{type:'text',text,attachments:[]},manual);
  const needs=fields.filter(([name])=>Object.hasOwn(issues,name));
  const preview=fields.flatMap(([name,field])=>{
    const value=values[name];
    if(!Object.hasOwn(values,name)||Object.hasOwn(issues,name)||value===field.default&&!Object.hasOwn(manual,name))return [];
    const display=typeof value==='boolean'?(value?'是':'否'):typeof value==='object'?'已填写':String(value);
    return [(field.title||name)+' '+(display.length>32?display.slice(0,32)+'…':display)];
  });

  async function submit(draft:MessageDraft) {
    const next=conversationInputs(schema,draft,manual);
    if (Object.keys(next.issues).length) {
      setAsked(true);
      setAttachmentIssue(next.issues.attachment_ids || (!draft.text.trim()?Object.values(next.issues)[0]:''));
      return false;
    }
    setAsked(false);setAttachmentIssue('');
    if(!await execute(draft,next.values))return false;
    setExpanded(false);setManual({});setText('');
    return true;
  }

  const issue=asked && (attachmentIssue || Object.entries(issues).find(([name])=>name!=='attachment_ids')?.[1]);
  const locked=busy||disabled;
  return <>
    {issue && <Alert type="warning" showIcon message={issue}
      description={needs.length && !expanded?'可以在消息中写明，或展开下方内容填写。':undefined}/>}
    {!!fields.length&&<details className="chat-missing" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
      <summary>{preview.length?'已识别 · '+preview.join('，'):'补充信息'}</summary>
      <div className="chat-fields">
        {fields.map(([name,field])=>{
          const value=values[name];
          const change=(v:unknown)=>setManual(prev=>({...prev,[name]:v}));
          return <label key={name}>{field.title||name}{schema?.required?.includes(name)?' *':''}
            {Array.isArray(field.enum)?<Select disabled={locked} value={value} onChange={change}
              options={field.enum.map((v:unknown)=>({label:String(v),value:v}))}/>:
              <ParameterValue schema={field} value={value} onChange={change} disabled={locked}/>}
            {asked&&issues[name]&&<small>{issues[name]}</small>}
          </label>;
        })}
        {Object.keys(manual).length>0&&<Button disabled={locked} onClick={()=>setManual({})}>恢复自动识别</Button>}
      </div>
    </details>}
    <ChatComposer options={options} identityKey={identityKey} disabled={disabled} busy={busy}
      onText={value=>{setText(value);setAttachmentIssue('');}} onSend={submit}/>
  </>;
}
