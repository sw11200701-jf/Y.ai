'use client';
import {revealComposer} from './reveal-composer';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Dropdown, Tooltip } from 'antd';
import { AudioOutlined, CloseOutlined, FileOutlined, LoadingOutlined, PaperClipOutlined, ReloadOutlined, ArrowUpOutlined } from '@ant-design/icons';
import { currentIdentityEpoch, request } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { inferChatMessage, encodeWav } from '@/lib/chat-message';
import { localFileError, messageError, validateUploadedAttachment } from '@/lib/workflow/messages';
import type { AttachmentMetadata, MessageDraft } from '@/lib/workflow/types';
type UploadItem={key:string;file?:File;preview?:string;status:'uploading'|'ready'|'failed';metadata?:AttachmentMetadata;error?:string};
export default function ChatComposer({disabled,busy,onSend,onText,identityKey,initialText='',options,onContent,editQuestion,placeholder}:{editQuestion?:MessageDraft;placeholder?:string;onContent?:(present:boolean)=>void;disabled?:boolean;busy?:boolean;onSend:(message:MessageDraft)=>Promise<boolean>;onText:(text:string)=>void;identityKey:string;initialText?:string;options?:ReactNode}){
  const [text,setText]=useState(initialText);const [items,setItems]=useState<UploadItem[]>([]);const [error,setError]=useState('');const [recording,setRecording]=useState(false);const [seconds,setSeconds]=useState(0);const [processing,setProcessing]=useState(false);
  const textarea=useRef<HTMLTextAreaElement>(null);const fileInput=useRef<HTMLInputElement>(null);const [accept,setAccept]=useState('');const mounted=useRef(true);const epoch=useRef(0);const urls=useRef(new Set<string>());const itemsRef=useRef(items);itemsRef.current=items;
  const media=useRef<MediaRecorder|undefined>(undefined);const stream=useRef<MediaStream|undefined>(undefined);const recordTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);const elapsed=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
  function stopTracks(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=undefined;clearTimeout(recordTimer.current);clearInterval(elapsed.current);}
  function clear(){epoch.current++;if(media.current?.state==='recording'){media.current.onstop=null;media.current.stop();}stopTracks();urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;clear();};},[]);
  useEffect(()=>{clear();setItems([]);setText(initialText);setError('');setRecording(false);setProcessing(false);},[identityKey]);
  useEffect(()=>{setText(initialText);},[initialText]);
  useLayoutEffect(()=>{const el=textarea.current;if(el){el.style.height='auto';el.style.height=Math.min(el.scrollHeight,220)+'px';}},[text]);
  async function upload(item:UploadItem){if(!item.file)return;const generation=epoch.current;const identity=currentIdentityEpoch();setItems(v=>v.map(x=>x.key===item.key?{...x,status:'uploading',error:undefined}:x));try{const body=new FormData();body.append('file',item.file);const value=validateUploadedAttachment(await request('/attachments',{method:'POST',body}));if(mounted.current&&generation===epoch.current&&identity===currentIdentityEpoch())setItems(v=>v.map(x=>x.key===item.key?{...x,status:'ready',metadata:value}:x));}catch(e){if(mounted.current&&generation===epoch.current)setItems(v=>v.map(x=>x.key===item.key?{...x,status:'failed',error:errorMessage(e)}:x));}}
  async function addFiles(files:File[]){setError('');if(itemsRef.current.length+files.length>8){setError('一条消息最多添加8个附件。');return;}const next:UploadItem[]=[];for(const file of files){const failure=localFileError(file,'mixed');if(failure){setError(failure);continue;}const preview=/^(image|audio)\//.test(file.type)?URL.createObjectURL(file):undefined;if(preview)urls.current.add(preview);next.push({key:crypto.randomUUID(),file,preview,status:'uploading'});}setItems(v=>[...v,...next]);for(const item of next)await upload(item);}
  function remove(key:string){setItems(v=>v.filter(x=>{if(x.key!==key)return true;if(x.preview){URL.revokeObjectURL(x.preview);urls.current.delete(x.preview);}return false;}));}
  async function record(){setError('');if(recording){media.current?.stop();return;}if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError('当前浏览器不支持本地录音，请使用支持麦克风的浏览器或上传音频文件。');return;}const generation=epoch.current;setProcessing(true);try{const audio=await navigator.mediaDevices.getUserMedia({audio:true});if(!mounted.current||generation!==epoch.current){audio.getTracks().forEach(t=>t.stop());return;}stream.current=audio;const recorder=new MediaRecorder(audio);media.current=recorder;const chunks:Blob[]=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=()=>{stopTracks();setRecording(false);setError('录音未完成，请检查麦克风后重试。');};recorder.onstop=async()=>{stopTracks();if(!mounted.current||generation!==epoch.current)return;setRecording(false);setProcessing(true);let context:AudioContext|undefined;try{context=new AudioContext();const decoded=await context.decodeAudioData(await new Blob(chunks,{type:recorder.mimeType}).arrayBuffer());const channels=Array.from({length:Math.min(2,decoded.numberOfChannels)},(_,i)=>decoded.getChannelData(i));const wav=encodeWav(channels,decoded.sampleRate);if(mounted.current&&generation===epoch.current)await addFiles([new File([wav],`录音-${Date.now()}.wav`,{type:'audio/wav'})]);}catch(e){if(mounted.current&&generation===epoch.current)setError(errorMessage(e));}finally{await context?.close();if(mounted.current&&generation===epoch.current)setProcessing(false);}};recorder.start();setProcessing(false);setRecording(true);setSeconds(0);elapsed.current=setInterval(()=>setSeconds(s=>s+1),1000);recordTimer.current=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},60_000);}catch(e){stopTracks();if(!mounted.current||generation!==epoch.current)return;setProcessing(false);const name=(e as Error).name;setError(name==='NotAllowedError'?'麦克风权限未开启。请在浏览器中允许麦克风，或上传已有音频。':name==='NotFoundError'?'未找到可用麦克风，请连接设备或上传音频。':'无法开始录音，请检查麦克风后重试。');}}
  const uploading=processing||items.some(x=>x.status==='uploading');const failed=items.some(x=>x.status==='failed');const message=inferChatMessage(text,items.flatMap(x=>x.metadata?[x.metadata]:[]));const validation=messageError(message);const locked=disabled||busy||recording||uploading;
  const pending=useRef(false);
  useEffect(()=>{
    onContent?.(!!text.trim()||items.length>0||recording||processing);
  },[text,items,recording,processing,onContent]);

  const [dropping,drop]=useState(false);
  useEffect(()=>{
    if(!editQuestion||!textarea.current||textarea.current.value||itemsRef.current.length)return;
    setItems(editQuestion.attachments.map(metadata=>({key:metadata.id,metadata,status:'ready'})));
    setText(editQuestion.text);
    onText(editQuestion.text);
    const field=textarea.current;
    field.focus({preventScroll:true});
    return revealComposer(field);
  },[editQuestion]);
  async function send(){
    if(locked||failed||validation||pending.current)return;
    const token=epoch.current;
    pending.current=true;
    setError('');
    try{
      const accepted=await onSend(message);
      if(!mounted.current||epoch.current!==token)return;
      if(!accepted){if(!textarea.current?.closest(".project-box")?.querySelector(".chat-missing[open]"))textarea.current?.focus({preventScroll:true});return;}
      setText('');setItems([]);
      urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();
    }catch(e){
      if(mounted.current&&epoch.current===token)setError(errorMessage(e));
    }finally{pending.current=false;}
  }
  return <div className="chat-composer" data-dropping={dropping}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!locked)drop(true);}}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))drop(false);}}
    onDrop={e=>{
      if(!e.dataTransfer.types.includes('Files'))return;
      e.preventDefault();drop(false);
      if(!locked)void addFiles(Array.from(e.dataTransfer.files));
    }}>
    {dropping&&<div className="drop-guide">松开即可添加资料</div>}
    <input ref={fileInput} hidden type="file" multiple accept={accept} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';void addFiles(files);}}/>
    {!!items.length&&<div className="chat-attachments">{items.map(item=><div className="chat-attachment" key={item.key}>{item.preview&&item.file?.type.startsWith('image/')?<img src={item.preview} alt={(item.file?.name||item.metadata?.filename)}/>:<FileOutlined/>}<div><strong>{(item.file?.name||item.metadata?.filename)}</strong>{item.preview&&item.file?.type.startsWith('audio/')&&<audio controls src={item.preview}/>}<small>{item.status==='uploading'?'正在上传…':item.status==='failed'?item.error:`${Math.ceil((item.file?.size??item.metadata?.size_bytes??0)/1024)} KB · ${item.file?"已就绪":"沿用本次附件"}`}</small></div>{item.status==='failed'&&<Button size="small" type="text" aria-label={`重试上传${(item.file?.name||item.metadata?.filename)}`} icon={<ReloadOutlined/>} onClick={()=>void upload(item)}/>}<Button size="small" type="text" disabled={busy} aria-label={`移除${(item.file?.name||item.metadata?.filename)}`} icon={<CloseOutlined/>} onClick={()=>remove(item.key)}/></div>)}</div>}
    <textarea ref={textarea} aria-label="消息内容" placeholder={placeholder||"向 AI 提问，或描述想完成的任务"} rows={2} value={text} disabled={disabled||busy||recording} onChange={e=>{setText(e.target.value);onText(e.target.value);}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.repeat&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();send();}}}/>
    <div className="chat-composer-controls" data-live={uploading||busy||recording}>{options}<Dropdown trigger={['click']} disabled={locked} menu={{items:[{key:'file',label:'上传文件或音频'},{key:'image',label:'上传图片'}],onClick:({key})=>{const accepted=key==='image'?'.png,.jpg,.jpeg,.webp':'.txt,.md,.pdf,.docx,.xlsx,.wav,.mp3,.m4a';setAccept(accepted);if(fileInput.current){fileInput.current.accept=accepted;fileInput.current.click();}}}}><Button type="text" aria-label="添加附件" title="上传文档、图片或音频，每个文件最多 10 MB" icon={<PaperClipOutlined/>}>添加附件</Button></Dropdown><span className="chat-composer-status" role="status">{recording?`录音中 ${seconds}秒 · 点击停止（最多60秒）`:uploading?'正在处理附件…':busy?'AI 正在执行任务…':'Shift + Enter 换行'}</span><Tooltip title={recording?'停止录音':'本地麦克风录音'}><Button type="text" aria-label={recording?'停止录音':'开始录音'} danger={recording} disabled={disabled||busy||uploading} shape="circle" icon={processing?<LoadingOutlined/>:<AudioOutlined/>} onClick={()=>void record()}/></Tooltip><Button type="primary" className="task-send" title="发送消息" aria-label="发送消息" shape="circle" icon={busy?<LoadingOutlined/>:<ArrowUpOutlined/>} disabled={!!locked||failed||!!validation} onClick={send}/></div>
    {error&&<div className="chat-input-error" role="alert">{error}</div>}{failed&&<div className="chat-input-error">附件上传失败，可点击重试或移除后发送。</div>}{validation&&(!!text.trim()||!!items.length)&&!uploading&&!failed&&!recording&&<p className="hint" role="status">{validation}</p>}{items.some(i=>i.metadata?.media_kind==='audio')&&<p className="hint">语音已作为附件。要直接提问，也可以补充文字。</p>}
  </div>;
}
