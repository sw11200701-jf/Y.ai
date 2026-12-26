'use client';
import {useRef,useEffect,useState} from 'react';
import {Button, Drawer, Input, Segmented, Select} from 'antd';
import {ArrowDownOutlined, ArrowRightOutlined,
  RightOutlined, SearchOutlined, ApartmentOutlined, DownOutlined, HistoryOutlined, ReloadOutlined, RobotOutlined} from '@ant-design/icons';
import type {Json} from '@/lib/api';
import {supplementalFields} from '@/lib/conversation-inputs';

import TaskSymbol from './task-symbol';

function type(item:Json){
  return item.primary?'主智能体':item.kind==='workflow'?'工作流':item.workflow_agent?'带工作流的智能体':'智能体';
}
function icon(item:Json){
  return item.primary?<span className="task-y" aria-hidden="true">Y</span>:item.kind==='workflow'?<ApartmentOutlined/>:<RobotOutlined/>;
}
function hint(item:Json){
  if(item.primary)return '先分析任务，需要时再查资料、调用工具或试跑私有草稿';
  const fields=supplementalFields(item.input_schema).slice(0,3).map(([name,f])=>f.title||name);
  if(fields.length)return '可写明'+fields.join('、');
  if(item.input_schema?.required?.includes('attachment_ids'))return '请准备要处理的文件';
  return item.kind==='workflow'?'工作流 · 描述任务即可开始':'智能体 · 可以直接提问';
}
export function TaskChoice({items,selected,busy,loading,change,refresh,history,project}:{
  items:Json[];selected?:string;busy:boolean;loading:boolean;change:(id:string)=>void;
  refresh:()=>void;history?:string;project:boolean;
}){
  const options=items.map(item=>({value:item.id,label:item.name,keywords:item.name+' '+type(item)+' '+hint(item),item}));
  return <div className="task-choice">
    <div className="chat-composer-options">
      <Select aria-label="选择智能体或工作流" showSearch optionFilterProp="keywords" popupMatchSelectWidth={false}
        notFoundContent={loading ? <span role="status">正在查找可用的助手…</span> : '未找到可使用的项目，换个名称试试'}
        placeholder="选择处理任务的助手" disabled={busy} aria-busy={loading}
        loading={loading} onChange={change} value={selected||undefined} variant="borderless"
        options={loading?[]:options} classNames={{popup:{root:'task-picker'}}} suffixIcon={<DownOutlined/>}
        labelRender={value=>{
          const option=items.find(item=>item.id===value.value);
          if(loading&&!option)return <span>正在读取助手…</span>;
          return option?<span className="chosen-task">{icon(option)}<span title={option.name}>{option.name}</span></span>:value.label;
        }}
        optionRender={({data:{item}})=><div className="pick-task">
          {icon(item)}<span><strong>{item.name}</strong>{!item.primary&&<small>{type(item)}</small>}<span>{hint(item)}</span></span>
        </div>}/>
      <Button type="text" icon={<ReloadOutlined/>} aria-label="刷新对话助手" disabled={busy||loading} title="刷新可用助手" onClick={refresh}/>
    </div>
    {history&&<Button type="text" icon={<HistoryOutlined/>} href={history} target="_blank" rel="noopener noreferrer"
      aria-label={project?'项目运行记录':'运行记录'}>{project?'项目运行记录':'运行记录'}</Button>}
  </div>;
}

// Build only from the current user's conversation catalogue. A task card never
// executes anything. A project name provides a visual cue, not an inferred permission.
export function TaskShelf({items,disabled,onChoose,expanded=false}:{
  items:Json[];onChoose:(id:string)=>void; disabled:boolean;expanded?:boolean;
}){
  const [show,all]=useState(false);
  const [query,setQuery]=useState('');
  const [kind,setKind]=useState('all');
  const visible=items.filter(item=>(kind==='all'||item.kind===kind)&&
    [item.name,type(item),hint(item)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const close=()=>{all(false);setQuery('');setKind('all');};
  const select=(id:string)=>{close();onChoose(id);};
  if(!items.length)return null;
  const render=(item:Json)=><button type="button" className="task-tile" key={item.id} disabled={disabled}
      onClick={()=>select(item.id)} title={item.name+' · '+hint(item)} aria-label={'选择'+item.name}>
      <TaskSymbol name={item.name} agent={item.kind!=='workflow'}/>
      <span className="task-summary"><strong>{item.name}</strong><small>{hint(item)}</small></span>
      <ArrowRightOutlined className="task-forward"/>
    </button>;
  return <section className="task-options" aria-label="切换任务" data-expanded={expanded}>
    <div className="task-options-label">
      <span>{expanded?'选择一个任务开始':'其他可用助手'}</span>
      {items.length>3&&<button type="button" disabled={disabled} onClick={()=>all(true)}>
        查看全部 {items.length} 项 <RightOutlined/>
      </button>}
    </div>
    <div className="task-list">{items.slice(0,3).map(render)}</div>
    <Drawer title="切换助手" open={show} onClose={close} width="min(460px, 100vw)">
      <div className="task-browser">
        <Input prefix={<SearchOutlined/>} allowClear maxLength={100} value={query} aria-label="查找助手"
          placeholder="搜索名称或所需信息" onChange={e=>setQuery(e.target.value)}/>
        {['agent','workflow'].every(k=>items.some(item=>item.kind===k))&&
          <Segmented value={kind} onChange={value=>setKind(String(value))} options={[
            {value:'all',label:'全部'},{value:'agent',label:'智能体'},{value:'workflow',label:'工作流'}
          ]}/>}
        {visible.length?visible.map(render):<p role="status">没有找到，可以换个关键词或查看全部。</p>}
      </div>
    </Drawer>
  </section>;
}

// Offer the next input in the spare margin of a long answer. On smaller
// screens the same action stays at the end, outside the reading area.
export function AnswerJump({primary}:{primary:boolean}){
  const [outOfView,show]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  function input(){
    return root.current?.parentElement?.querySelector<HTMLTextAreaElement>(
      primary?'.primary-box textarea':'.project-box textarea[aria-label="消息内容"]');
  }
  useEffect(()=>{
    const field=input();
    if(!field||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(([entry])=>show(!entry.isIntersecting));
    observer.observe(field);
    return ()=>observer.disconnect();
  },[primary]);
  return <div ref={root} className="answer-jump">
    {outOfView&&<Button type="text" aria-label={primary?'继续提问':'回到输入框'} title={primary?'继续提问':'回到输入框'}
      icon={<ArrowDownOutlined/>} onClick={()=>{
        const field=input();
        field?.closest('.task-box')?.scrollIntoView({block:'nearest'});
        if(field&&!field.disabled)field.focus({preventScroll:true});
      }}/>}
  </div>;
}

export function TaskHeading(){
  return <div className="task-heading">
    <span className="task-gem" aria-hidden="true"/>
    <h1>有什么可以帮你？</h1>
  </div>;
}
