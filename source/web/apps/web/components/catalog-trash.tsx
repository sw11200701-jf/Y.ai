'use client';
import { useRef, useState } from 'react';
import { Button, Modal } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { currentIdentityEpoch, request, type Json } from '@/lib/api';
import { formatError, type FormattedError } from '@/lib/errors';
import { ErrorBanner } from './shared';

export default function CatalogTrash({item, database=false, reload}:{
  item:Json; database?:boolean; reload:()=>Promise<void>
}){
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormattedError>();
  const pending = useRef(false);
  const revision = useRef('');
  const epoch = useRef(0);
  const label = database ? '数据库' : '知识库';
  const path = (database?'/databases/':'/knowledge-bases/')+encodeURIComponent(item.id);
  if(item.metadata_only || item.restricted || item.access?.edit!==true || item.access?.read!==true) return null;
  async function operate(confirm:boolean){
    if(pending.current) return;
    pending.current=true;
    setBusy(true);
    setError(undefined);
    if(!confirm){
      epoch.current=currentIdentityEpoch();
      setOpened(true);
      revision.current='';
    }
    try {
      if(epoch.current!==currentIdentityEpoch()) return;
      if(!confirm && database){
        revision.current=await request<string>(path,{},async response=>{
          const value=await response.json();
          const tag=response.headers.get('etag');
          if(!tag || value.id!==item.id || value.name!==item.name) throw Error('数据库信息已变化，请刷新目录后重试。');
          return tag;
        });
      } else if(confirm && (!database || revision.current)){
        await request(path,{method:'DELETE',headers:database?{'If-Match':revision.current}:{}});
        if(epoch.current!==currentIdentityEpoch())return;
        setOpened(false);
        await reload();
      }
    } catch(e) {
      if(epoch.current===currentIdentityEpoch()) setError(formatError(e));
    } finally {pending.current=false; setBusy(false);}
  }
  return <>
    <Button type="text" danger className="resource-trash" icon={<DeleteOutlined/>}
      aria-label={'删除'+label+' '+item.name} title={'删除'+label} onClick={()=>void operate(false)}/>
    <Modal centered open={opened} title={'删除'+label+'？'} onCancel={()=>setOpened(false)}
      okText="确认删除" cancelText="取消" okButtonProps={{danger:true,disabled:busy||!!error}}
      closable={!busy} cancelButtonProps={{disabled:busy}} maskClosable={!busy} keyboard={!busy} onOk={()=>void operate(true)}>
      <p>“{item.name}”将移入回收站。关联的{database?'数据表':'文档'}将无法通过此{label}访问。</p>
      <ErrorBanner error={error}/>
    </Modal>
    {!opened && <ErrorBanner error={error}/>}
  </>;
}
