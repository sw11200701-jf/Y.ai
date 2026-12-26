'use client';
import {useRef,useState} from 'react';
import {Alert,Button,Input,Modal} from 'antd';
import {UploadOutlined} from '@ant-design/icons';
import {currentIdentityEpoch,request,type Json} from '@/lib/api';
import {formatError,type FormattedError} from '@/lib/errors';
import {ErrorBanner} from './shared';
import {useDraftDialog} from './form-guide';

export function checkSpreadsheet(file?:Pick<File,'name'|'size'>){
  if(!file)return '请先选择要导入的 Excel 或 CSV 文件。';
  if(!/\.(xlsx|csv)$/i.test(file.name))return '请选择 .xlsx 或 .csv 文件。旧版 Excel 请先另存为 .xlsx。';
  if(!file.size)return '文件里没有内容，请选择含有表头和数据的文件。';
  if(file.size>5*1024*1024)return '文件超过 5 MB，请拆分为较小的表格后再导入。';
  return '';
}

/** Import creates a draft only. The usual data check and explicit publication still follow. */
export default function TableImport({databaseId,enabled,onCreated,onCheck}:{
  databaseId:string;enabled:boolean;onCreated:(table:Json,batch:Json)=>void;onCheck:()=>void;
}){
  const [open,setOpen]=useState(false);
  const [file,setFile]=useState<File>();
  const [name,setName]=useState('');
  const [sheet,setSheet]=useState('');
  const [error,setError]=useState<FormattedError>();
  const [unknown,setUnknown]=useState(false);
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  const context=useRef(databaseId);
  context.current=databaseId;
  function reset(){
    setOpen(false);setFile(undefined);setName('');setSheet('');setError(undefined);setUnknown(false);
  }
  const dialog=useDraftDialog(open,busy,'表格导入',reset);
  function choose(value?:File){
    setError(undefined);setFile(value);setSheet('');
    setName(value?.name.replace(/\.[^.]*$/,'').slice(0,120)||'');
    if(value){
      dialog.mark();
      const warning=checkSpreadsheet(value);
      if(warning)setError({message:warning});
    }
  }
  async function upload(){
    if(!enabled||!open||sending.current||unknown)return;
    const problem=checkSpreadsheet(file);
    if(problem||!file){setError({message:problem});return;}
    if(!name.trim()){setError({message:'请给数据表起个名字。'});return;}
    const epoch=currentIdentityEpoch();
    const current=()=>currentIdentityEpoch()===epoch&&context.current===databaseId;
    const body=new FormData();
    body.append('file',file);
    body.append('name',name.trim());
    if(sheet.trim())body.append('sheet_name',sheet.trim());
    sending.current=true;setBusy(true);setError(undefined);
    try{
      const reply=await request('/databases/'+encodeURIComponent(databaseId)+'/imports',{method:'POST',body});
      if(!current())return;
      if(!reply?.table?.id||reply.table.database_id!==databaseId||!reply.batch?.id||reply.requires_publish!==true){
        setUnknown(true);
        return;
      }
      dialog.saved();reset();
      onCreated(reply.table,reply.batch);
    }catch(e){
      if(!current())return;
      const issue=formatError(e);
      const failure=e as {status?:number;writeUnconfirmed?:boolean};
      if(failure.writeUnconfirmed||Number(failure.status)>=500||issue.message.includes('避免重复提交'))setUnknown(true);
      else setError(issue);
    }finally{sending.current=false;setBusy(false);}
  }
  function verify(){dialog.saved();reset();onCheck();}
  return <>
    <Button icon={<UploadOutlined/>} type="primary" disabled={!enabled} onClick={()=>setOpen(true)}>从表格建表</Button>
    <Modal open={open} title="从表格建表" destroyOnHidden maskClosable={false} closable={!busy}
      keyboard={!busy} onCancel={unknown?verify:dialog.close}
      footer={unknown?<Button type="primary" onClick={verify}>返回数据表核对</Button>:undefined}
      onOk={()=>void upload()} okText="识别各列并检查" confirmLoading={busy} cancelButtonProps={{disabled:busy}}
      okButtonProps={{disabled:!enabled||!file||!!checkSpreadsheet(file)}}>
      {unknown?<Alert type="warning" showIcon message="还不能确定数据表是否已创建"
        description="请先在数据表列表中查找刚才的表名，避免重复导入。"/>:<>
        <ErrorBanner error={error}/>
        <p>文件第一行请放列名。系统会识别每列的名称和类型，等你检查后再发布。</p>
        <p><label>选择 Excel 或 CSV 文件（最多 5 MB）<br/>
          <input type="file" accept=".xlsx,.csv" disabled={busy} onChange={e=>choose(e.target.files?.[0])}/></label></p>
        {file&&<>
          <label>数据表名称<Input value={name} maxLength={120} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
          {/\.xlsx$/i.test(file.name)&&<p><label>工作表名称<Input disabled={busy} value={sheet} placeholder="只有一张工作表时可留空" onChange={e=>setSheet(e.target.value)}/></label></p>}
        </>}
      </>}
    </Modal>
  </>;
}
