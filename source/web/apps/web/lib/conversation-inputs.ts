import type { Json } from './api';
import type { MessageDraft } from './workflow/types';
import { inputDefaults } from './workflow/debug-inputs';
import { businessInputProblems } from './workbench-application';

const reserved = new Set(['__proto__','constructor','prototype','identity','session_id','tenant_id','workspace_id','actor_id','operator_id','principal_id','user_id']);
const promptName = /^(?:text|query|prompt|message|question|content|input|user_input|user_query|instruction|request|问题|正文|文本|提问|任务描述)$/i;

function fields(schema?:Json): [string,Json][] {
  return Object.entries(schema?.properties || {}).filter(([key,field])=>
    !reserved.has(key) && field && typeof field==='object' && !Array.isArray(field)) as [string,Json][];
}

function promptKey(entries:[string,Json][]) {
  const plain = entries.filter(([,f])=> f.type==='string' && !f.enum && !f.pattern && !f.format);
  const named = plain.filter(([key,f])=>promptName.test(key)||promptName.test(f.title||''));
  const text = named.find(([key])=>key==='text');
  if (text) return text[0];
  if (named.length===1) return named[0][0];
  if (entries.length===1 && plain.length===1) {
    const [key,f] = plain[0];
    // A project number, date or account should not receive a whole sentence.
    if (!/(?:^|_)(?:id|code|no|number|date|email|phone|name|account|company|project)(?:$|_)|编号|单号|申请号|日期|名称|客户|账号|邮箱|手机/i.test(key+'_'+(f.title||''))) return key;
  }
}

export function supplementalFields(schema?:Json) {
  const entries=fields(schema), prompt=promptKey(entries);
  return entries.filter(([key])=>key!==prompt && key!=='attachment_ids');
}

// Only recognize a literal prefix and a fixed number of digits. Never execute a schema regex here.
function identifier(pattern:unknown, text:string) {
  if (typeof pattern!=='string') return;
  const rule=/^\^([A-Za-z0-9_-]{0,32})(?:\[0-9\]|\\d)\{([1-9][0-9]?)\}\$$/.exec(pattern);
  if (!rule) return;
  const [,prefix,width]=rule;
  const hits=(text.match(/[a-zA-Z0-9_-]+/g)||[]).filter(word=>
    word.startsWith(prefix) && word.length===prefix.length+Number(width) && /^\d+$/.test(word.slice(prefix.length)));
  return [...new Set(hits)];
}

function labelled(key:string, field:Json, text:string) {
  const title=typeof field.title==='string'?field.title:'';
  const names=[key,title,title.replace(/[（(][^（）()]*[）)]$/u,'').trim()]
    .filter((name):name is string=>typeof name==='string' && name.length>0 && name.length<121);
  const hits:string[]=[];
  for (const label of new Set(names)) {
    let start=0;
    while(start<text.length){
      const pos=text.indexOf(label,start);
      if(pos<0)break;
      start=pos+label.length;
      if(pos && /[a-zA-Z0-9_]/.test(text[pos-1]) && /[a-zA-Z0-9_]/.test(label[0]))continue;
      const match=/^[ \t]*(?:[:：=]|为|是)[ \t]*([^\n，；;。]+)/u.exec(text.slice(start));
      if(match)hits.push(match[1].split(/,(?!\d{3}(?:\D|$))/)[0].trim());
    }
  }
  return [...new Set(hits)];
}

function scalar(value:string, field:Json) {
  if(field.type==='boolean'){
    if(/^(?:是|真|需要|开启|true|1)$/i.test(value))return true;
    if(/^(?:否|假|不需要|关闭|false|0)$/i.test(value))return false;
    return;
  }
  if(field.type==='integer'||field.type==='number'){
    const unit=/[（(](万元|元|天|周|月|笔|份|%)[）)]$/.exec(field.title||'')?.[1];
    const raw=unit && value.endsWith(unit)?value.slice(0,-unit.length).trim():value;
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw))return;
    const num=Number(raw.replaceAll(',',''));
    if(!Number.isFinite(num) || Math.abs(num)>Number.MAX_SAFE_INTEGER || (field.type==='integer'&&!Number.isSafeInteger(num)))return;
    return num;
  }
  if(field.type==='string')return value;
  if(field.type==='null'&&value==='null')return null;
}

// Accept only declared business fields, even when the user pastes a JSON object.
function declared(value:unknown, field:Json, depth=0):unknown {
  if(depth>16)return;
  if(field.type==='array' && Array.isArray(value)) return value.map(v=>declared(v,field.items||{},depth+1));
  if(field.type==='object' && value && typeof value==='object' && !Array.isArray(value)) {
    const filtered:Json={};
    for(const [key,sub] of fields(field)) if(Object.hasOwn(value,key)) filtered[key]=declared((value as Json)[key],sub,depth+1);
    return filtered;
  }
  return value;
}

function invalid(value:unknown, field:Json):boolean {
  if(Array.isArray(field.enum) && !field.enum.includes(value))return true;
  if(field.type==='object' && value && typeof value==='object' && !Array.isArray(value)){
    return fields(field).some(([key,sub])=>Object.hasOwn(value,key) && invalid((value as Json)[key],sub));
  }
  if(typeof value==='string'){
    const codes=identifier(field.pattern,value);
    if(codes && codes[0]!==value)return true;
  }
  if(typeof value==='string' && field.maxLength!=null && Array.from(value).length>field.maxLength)return true;
  if(typeof value==='number' && ((field.minimum!=null && value<field.minimum)||(field.maximum!=null && value>field.maximum)))return true;
  if(Array.isArray(value))return (field.maxItems!=null && value.length>field.maxItems) ||
    Boolean(field.items && value.some(v=>businessInputProblems({type:'object',properties:{item:field.items},required:['item']},{item:v}).length || invalid(v,field.items)));
  return false;
}

export function conversationInputs(schema:Json|undefined, draft:MessageDraft, manual:Json={}) {
  const entries=fields(schema), prompt=promptKey(entries), text=draft.text.trim();
  const recognized:Json={}, issues:Record<string,string>={};
  let structured:Json|undefined;
  if(text.startsWith('{') && entries.some(([key])=>key!==prompt)){
    try { const parsed=JSON.parse(text); if(parsed && typeof parsed==='object' && !Array.isArray(parsed))structured=parsed; }
    catch { /* Ordinary text may also start with a brace. */ }
  }
  for(const [key,f] of entries) {
    const title=f.title||key, required=schema?.required?.includes(key);
    if(key==='attachment_ids'){
      if(draft.attachments.length && f.type==='array')recognized[key]=draft.attachments.map(item=>item.id);
      else if(required)issues[key]='请添加附件';
      continue;
    }
    if(key===prompt){
      if(text)recognized[key]=draft.text;
      else if(required && !Object.hasOwn(f,'default'))issues[key]='请写一句希望如何处理附件';
      continue;
    }
    if(Object.hasOwn(manual,key) && manual[key]!==undefined){
      recognized[key]=declared(manual[key],f);
      continue;
    }
    if(structured && Object.hasOwn(structured,key)){
      recognized[key]=declared(structured[key],f);
      continue;
    }
    if(!text || structured) continue;
    const codes=identifier(f.pattern,text);
    if(codes){
      const labelledCodes=labelled(key,f,text).filter(v=>codes.includes(v));
      if(labelledCodes.length===1)recognized[key]=labelledCodes[0];
      else if(codes.length>1)issues[key]='找到多个'+title+'，请指定一个';
      else if(codes.length===1 && entries.every(([other,field])=>other===key||field.pattern!==f.pattern))recognized[key]=codes[0];
      continue;
    }
    let hits=labelled(key,f,text);
    const isIdentifier=/(?:^|_)(?:id|code|no|number|project)(?:$|_)|编号|单号|申请号|合同号/i.test(key+'_'+title);
    if(!hits.length && f.type==='string' && !f.enum && !f.pattern && isIdentifier && entries.length===1){
      hits=[...new Set((text.match(/[A-Za-z0-9_-]+/g)||[]).filter(v=>/^[a-z][a-z0-9]*[-_]\d{2,}$/i.test(v)))];
    }
    if(!hits.length && entries.length===1) {
      if(f.type==='string' && !f.enum && /^[A-Za-z0-9_-]+$/.test(text) && !f.pattern)hits=[text];
      else if(f.type!=='string' && scalar(text,f)!==undefined)hits=[text];
    }
    if(!hits.length && Array.isArray(f.enum)){
      hits=f.enum.filter((v:unknown)=>typeof v==='string' && v.length>0 && text===v);
    }
    if(hits.length>1)issues[key]='找到多个'+title+'，请指定一个';
    else if(hits.length){
      const value=scalar(hits[0],f);
      if(value===undefined)issues[key]='请核对'+title;
      else recognized[key]=value;
    }
  }
  const shape:Json={type:'object',...schema,properties:Object.fromEntries(entries)};
  const values=inputDefaults(shape,recognized);
  // A default or pasted ID is never an upload receipt.
  if(!draft.attachments.length)delete values.attachment_ids;
  for(const [key,f] of entries) {
    const title=key===prompt?'消息内容':f.title||key;
    if(issues[key])continue;
    const problem=businessInputProblems({type:'object',properties:{[key]:{...f,title}},required:shape.required},values)[0];
    if (shape.required?.includes(key) && typeof values[key]==='string' && !values[key].trim() && !Object.hasOwn(f,'default')) {
      issues[key]='请填写'+title;
      continue;
    }
    if(problem)issues[key]=problem;
    else if(Object.hasOwn(values,key) && invalid(values[key],f))issues[key]='请核对'+title+'的格式或取值';
  }
  return {values,issues};
}
