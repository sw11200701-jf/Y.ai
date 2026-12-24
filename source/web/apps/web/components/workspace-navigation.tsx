'use client';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { DownOutlined } from '@ant-design/icons';

type Item={id:string;title:string;icon:ReactNode;group:string};
export default function WorkspaceNavigation({items,selected,onIntent,onNavigate,compact=false}:{
  items:Item[];selected:string;onIntent?:(id:string)=>void;onNavigate:(id:string)=>void;compact?:boolean
}){
  const groups=Array.from(new Set(items.map(item=>item.group)));
  const current=items.find(p=>p.id===selected)?.group;
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  useEffect(()=>{if(current)setExpanded(prev=>({...prev,[current]:true}));},[current,selected]);
  return <nav className="yai-navigation" aria-label="工作空间菜单">
    {groups.map(group=>{
      const basic=group==='工作空间';
      const visible=basic||compact||(expanded[group]??group===current);
      return <Fragment key={group}>
        {basic||compact?<div className="yai-group" aria-hidden>{group}</div>:
          <button type="button" className="yai-group" aria-expanded={visible}
            onClick={()=>setExpanded(prev=>({...prev,[group]:!visible}))}>{group}<DownOutlined rotate={visible?0:-90}/></button>}
        {visible&&items.filter(item=>item.group===group).map(item=>
          <button type="button" key={item.id} title={compact?item.title:undefined} aria-label={item.title} data-page={item.id}
            aria-current={selected===item.id?'page':undefined} className={'nav-item'+(selected===item.id?' active':'')}
            onPointerEnter={()=>onIntent?.(item.id)} onFocus={()=>onIntent?.(item.id)} onClick={()=>onNavigate(item.id)}>
            {item.icon}<span>{item.title}</span>
          </button>)}
      </Fragment>;
    })}
  </nav>;
}
