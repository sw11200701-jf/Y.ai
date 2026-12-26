'use client';
import {useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {AppstoreOutlined, DownOutlined, SettingOutlined} from '@ant-design/icons';
import styles from './workspace-navigation.module.css';

type Item = {id:string; title:string; icon:ReactNode};
const frequent = ['workbench','agents','data','runs','approvals'];
const groups = [
  {id:'tools', title:'模型与工具', icon:<AppstoreOutlined/>, pages:['models','extensions','plugins','finance-sample']},
  {id:'settings', title:'空间设置', icon:<SettingOutlined/>, pages:[
    'accounts','roles','chunker-settings','platform-access','api-docs','applications','workspace-logs',
  ]},
];
const grouped = new Set(groups.flatMap(g=>g.pages));

export default function WorkspaceNavigation({items,selected,onIntent,onNavigate}:{
  items:Item[]; selected:string; onIntent?:(id:string)=>void; onNavigate:(id:string)=>void;
}){
  const uid=useId();
  const owner=groups.find(group=>group.pages.includes(selected))?.id;
  const [expanded,expand]=useState(owner);
  const nav=useRef<HTMLElement>(null);
  const signature=items.map(item=>item.id).join('|');
  useLayoutEffect(()=>{expand(owner);},[owner,selected]);
  useLayoutEffect(()=>{
    const root=nav.current;
    const active=root?.querySelector<HTMLElement>('[aria-current=page]');
    if(!root||!active||!active.offsetHeight)return;
    const show=()=>{
      const box=root.getBoundingClientRect(),rect=active.getBoundingClientRect();
      if(rect.height && (rect.top<box.top||rect.bottom>box.bottom))
        root.scrollTop+=rect.top-box.top-(box.height-rect.height)/2;
    };
    show();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(show):undefined;
    observer?.observe(root);
    return ()=>observer?.disconnect();
  },[selected,signature,expanded]);
  const byId=new Map(items.map(item=>[item.id,item]));
  const pick=(ids:string[])=>ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[]);
  // Newly authorized pages stay accessible even before they have a category.
  const daily=[...pick(frequent),...items.filter(item=>!grouped.has(item.id)&&!frequent.includes(item.id))];
  const secondary=groups.filter(group=>group.pages.some(id=>byId.has(id)));
  const itemButton=(item:Item)=><button type="button" key={item.id} data-page={item.id}
    aria-current={selected===item.id?'page':undefined} className={`nav-item ${styles.item}${selected===item.id?' active':''}`}
    onPointerEnter={()=>onIntent?.(item.id)} onFocus={()=>onIntent?.(item.id)} onClick={()=>onNavigate(item.id)}>
    {item.icon}<span>{item.title}</span>
  </button>;
  return <nav ref={nav} className={styles.navigation} aria-label="工作空间菜单">
    {daily.map(itemButton)}
    {secondary.length>0 && daily.length>0 && <hr/>}
    {secondary.map(group=>{
      const open=group.id===expanded;
      const id=uid+'-'+group.id;
      return <div className="rail-folder" key={id} data-section={group.id}>
        <button type="button" className={`nav-item rail-toggle${!open && owner===group.id?' active':''}`}
          aria-expanded={open} aria-controls={id} onClick={event=>{
            const button=event.currentTarget;
            expand(open?undefined:group.id);
            if(!open)requestAnimationFrame(()=>{
              const root=nav.current;
              if(!root||!button.isConnected)return;
              const block=button.parentElement!.getBoundingClientRect(),box=root.getBoundingClientRect();
              if(block.bottom>box.bottom)root.scrollTop+=Math.min(block.bottom-box.bottom,block.top-box.top);
            });
          }}>
          {group.icon}<span>{group.id==='tools'&&!byId.has('extensions')&&!byId.has('plugins')?'更多功能':group.title}</span><DownOutlined className="rail-arrow"/>
        </button>
        <div className="rail-items" hidden={!open} id={id}>{pick(group.pages).map(itemButton)}</div>
      </div>;
    })}
  </nav>;
}
