'use client';
import { App, type FormInstance } from 'antd';
import { useEffect, useRef } from 'react';
import { useLeaveConfirmation } from './workflow-studio/use-leave-confirmation';

/** Form buttons in a modal are outside <Form>. Bring the first invalid field into view. */
export async function checkedFields<T>(form:FormInstance<T>){
  try{return await form.validateFields();}
  catch(error){
    const first=(error as any)?.errorFields?.[0]?.name;
    if(first){
      requestAnimationFrame(()=>{
        const field=form.getFieldInstance(first);
        const entry=field?.nativeElement??field?.input??field;
        if(entry instanceof HTMLElement){
          let panel=entry.closest('details');
          while(panel){panel.open=true;panel=panel.parentElement?.closest('details')??null;}
        }
        form.scrollToField(first,{block:'center',focus:true});
      });
    }
    throw error;
  }
}

type Check=()=>boolean|Promise<boolean>;
export function useProtectChanges(active:boolean,dirty:()=>boolean,check:Check){
  const state=useRef({active,dirty,check});
  state.current={active,dirty,check};
  useEffect(()=>{
    if(!active)return;
    function before(event:Event){
      const now=state.current;
      if(!now.active||!now.dirty())return;
      const wait=(event as CustomEvent).detail?.waitUntil;
      if(wait)wait(now.check());else event.preventDefault();
    }
    function unload(event:BeforeUnloadEvent){
      const now=state.current;
      if(now.active&&now.dirty()){event.preventDefault();event.returnValue='';}
    }
    window.addEventListener('zhangpu:before-navigation',before);
    window.addEventListener('beforeunload',unload);
    return()=>{
      window.removeEventListener('zhangpu:before-navigation',before);
      window.removeEventListener('beforeunload',unload);
    };
  },[active]);
}

/** Track user edits only. Opening a form with defaults must not trigger a discard prompt. */
export function useDraftDialog(open:boolean,busy:boolean,title:string,onClose:()=>void,changed?:()=>boolean){
  const {modal,message}=App.useApp();
  const edited=useRef(false);
  const dirty=()=>edited.current||!!changed?.();
  const {guard,dismiss}=useLeaveConfirmation({
    dirty,blocked:()=>busy,container:()=>document.body,
    show:options=>modal.confirm({...options,title:title+'尚未保存',zIndex:1800,okText:'放弃修改',cancelText:'继续填写'}),
    onError:()=>void message.error('暂时无法关闭，请先保存填写的内容。'),
  });
  useProtectChanges(open,dirty,guard);
  useEffect(()=>{if(!open){edited.current=false;dismiss();}},[open,dismiss]);
  return {
    guard,
    mark:()=>{edited.current=true;},
    saved:()=>{edited.current=false;},
    close:async()=>{if(await guard()){edited.current=false;onClose();}},
  };
}
