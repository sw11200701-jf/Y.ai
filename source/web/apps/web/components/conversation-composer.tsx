'use client';
import {useEffect, useState, type ReactNode} from 'react';
import {Alert, Button, Select} from 'antd';
import type {Json} from '@/lib/api';
import {conversationInputs, supplementalFields} from '@/lib/conversation-inputs';
import type {MessageDraft} from '@/lib/workflow/types';
import ChatComposer from './chat-composer';
import {ParameterValue} from './agent-parameter-editor';

type Props={
  identityKey:string; schema?:Json; options?:ReactNode; followUp?:boolean; editQuestion?:MessageDraft&{manual:Json}; disabled:boolean; busy:boolean;
  onDraft?:(changed:boolean)=>void;
  execute:(draft:MessageDraft,inputs:Json,manual:Json)=>Promise<boolean>;
};

export default function ConversationComposer({identityKey,schema,options,disabled,busy,execute,onDraft,followUp,editQuestion}:Props) {
  const [content,setContent]=useState(false);
  const [text,setText]=useState('');
  const [manual,setManual]=useState<Json>({});
  const [asked,setAsked]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [attachmentIssue,setAttachmentIssue]=useState('');
  useEffect(()=>{onDraft?.(content||Object.keys(manual).length>0);},[onDraft,content,manual]);
  useEffect(()=>()=>onDraft?.(false),[onDraft]);
  useEffect(()=>{
    if(editQuestion){
      setAsked(false);setAttachmentIssue('');setManual(editQuestion.manual);
      setExpanded(Object.keys(editQuestion.manual).length>0);
    }
  },[editQuestion]);
  const fields=supplementalFields(schema);
  const {values,issues}=conversationInputs(schema,{type:'text',text,attachments:[]},manual);
  const needs=fields.filter(([name])=>Object.hasOwn(issues,name));
  const preview=fields.flatMap(([name,field])=>{
    const value=values[name];
    if(!Object.hasOwn(values,name)||Object.hasOwn(issues,name)||value===field.default&&!Object.hasOwn(manual,name))return [];
    const display=typeof value==='boolean'?(value?'是':'否'):typeof value==='object'?'已填写':String(value);
    return [(Object.hasOwn(manual,name)?'手填 ':'')+(field.title||name)+' '+(display.length>32?display.slice(0,32)+'…':display)];
  });

  async function submit(draft:MessageDraft) {
    const next=conversationInputs(schema,draft,manual);
    if (Object.keys(next.issues).length) {
      setAsked(true);
      if(needs.length){
        setExpanded(true);
        requestAnimationFrame(()=>{
          const first=document.querySelector<HTMLElement>('.project-box .chat-fields [data-invalid=true]');
          first?.querySelector<HTMLElement>('input,textarea,select,[role=combobox]')?.focus({preventScroll:true});
          first?.closest('.project-box')?.scrollIntoView({block:'nearest'});
        });
      }
      setAttachmentIssue(next.issues.attachment_ids || (!draft.text.trim()?Object.values(next.issues)[0]:''));
      return false;
    }
    setAsked(false);setAttachmentIssue('');
    if(!await execute(draft,next.values,manual))return false;
    setExpanded(false);setManual({});setText('');
    return true;
  }

  const issue=asked && (attachmentIssue || Object.entries(issues).find(([name])=>name!=='attachment_ids')?.[1]);
  const locked=busy||disabled;
  const titles=fields.filter(([name])=>schema?.required?.includes(name)).map(([name,field])=>field.title||name);
  const file=schema?.required?.includes('attachment_ids');
  const placeholder=followUp?'输入新的任务，每次发送会单独处理':titles.length?
    '可以写明'+titles.slice(0,3).join('、')+(titles.length>3?'等信息':''):
    file?'添加需要处理的文件，再写一句希望如何处理':'说说要做什么，或把资料拖到这里';
  return <div className="task-box project-box">
    {options}
    {issue && <Alert type="warning" showIcon message={issue}
      description={needs.length && !expanded?'可以在消息中写明，或展开下方内容填写。':undefined}/>}
    {!!fields.length&&<details className="chat-missing" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
      <summary>
        {asked&&needs.length?'请补充 '+needs.length+' 项信息':preview.length?
          (Object.keys(manual).length?'请核对 · ':'已识别 · ')+preview.slice(0,3).join('，')+(preview.length>3?' 等 '+preview.length+' 项':''):titles.length?'填写提示':'补充信息（选填）'}
      </summary>
      <p className="field-note">{Object.keys(manual).length?'已手填的信息会优先使用，修改问题后请核对。':'可以在问题里写明，也可以在这里直接补充。'}</p>
      <div className="chat-fields">
        {fields.map(([name,field])=>{
          const value=values[name];
          const change=(v:unknown)=>setManual(prev=>({...prev,[name]:v}));
          return <label key={name} data-invalid={!!asked&&!!issues[name]}>{field.title||name}{schema?.required?.includes(name)?' *':''}
            {Array.isArray(field.enum)?<Select disabled={locked} value={value} onChange={change}
              options={field.enum.map((v:unknown)=>({label:String(v),value:v}))}/>:
              <ParameterValue schema={field} value={value} onChange={change} disabled={locked}/>}
            {asked&&issues[name]&&issues[name]!==issue&&<small>{issues[name]}</small>}
          </label>;
        })}
        {Object.keys(manual).length>0&&<Button disabled={locked} onClick={()=>setManual({})}>恢复自动识别</Button>}
      </div>
    </details>}
    <ChatComposer onContent={setContent} editQuestion={editQuestion} placeholder={placeholder} identityKey={identityKey} disabled={disabled} busy={busy}
      onText={value=>{setText(value);setAttachmentIssue('');}} onSend={submit}/>
  </div>;
}
