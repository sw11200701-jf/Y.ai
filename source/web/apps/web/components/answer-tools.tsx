'use client';
import {useEffect, useState} from 'react';
import {CheckOutlined, CopyOutlined, DownloadOutlined} from '@ant-design/icons';

export default function AnswerTools({text}:{text:string}){
  const [status,update]=useState('');
  useEffect(()=>{
    if(!status)return;
    const timer=window.setTimeout(()=>update(''),3400);
    return ()=>window.clearTimeout(timer);
  },[status]);
  async function copy(){
    try{await navigator.clipboard.writeText(text);update('已复制');}
    catch{update('浏览器未允许复制，请选中回答后手动复制。');}
  }
  function save(){
    try{
      const file=new Blob(['\uFEFF',text],{type:'text/plain;charset=utf-8'});
      const link=document.createElement('a');
      link.href=URL.createObjectURL(file);
      link.download='Yai-任务结果-'+new Date().toISOString().slice(0,10)+'.txt';
      window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      link.click();
    }catch{update('无法保存文件，请复制回答。');}
  }
  if(!text.trim())return null;
  return <div className="answer-tools">
    <button type="button" aria-label="复制回答" title="复制回答" onClick={()=>void copy()}>
      {status==='已复制'?<CheckOutlined/>:<CopyOutlined/>}复制回答
    </button>
    <button type="button" aria-label="保存文本" title="保存为文本" onClick={save}><DownloadOutlined/>保存文本</button>
    <span role="status">{status}</span>
  </div>;
}
