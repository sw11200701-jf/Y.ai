const test=require('node:test');
const assert=require('node:assert/strict');
const load=require('./ts-loader.cjs');
const {conversationInputs:recognize,supplementalFields:extra}=load('lib/conversation-inputs.ts',{
  './workflow/debug-inputs':load('lib/workflow/debug-inputs.ts'),
  './workbench-application':load('lib/workbench-application.ts'),
});
const {toMessageEnvelope}=load('lib/workflow/messages.ts');
const msg=(text,attachments=[])=>({type:attachments.length?(text?'mixed':'file'):'text',text,attachments});
const form=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const plain=v=>JSON.parse(JSON.stringify(v));
const equal=(a,b)=>assert.deepStrictEqual(plain(a),b);
const review=form({text:{type:'string',minLength:1,maxLength:16000}});
test('one original message for finance and plain agents, with upload receipts intact',()=>{
  const text='请核对三份融资报价。\n  注意到期日及到账时间。 ';
  const doc={id:'attachmentA',media_kind:'document',filename:'清单.pdf',size_bytes:20};
  const draft=msg(text,[doc]);
  equal(extra(review),[]);
  equal(recognize(review,draft),{values:{text},issues:{}});
  equal(toMessageEnvelope(draft),{type:'mixed',text,attachment_ids:['attachmentA']});
  equal(recognize(undefined,draft),{values:{},issues:{}});
  equal(recognize(form({prompt:{type:'string'}}),draft).values,{prompt:text});
  const missing=recognize(review,msg('',[doc]));
  assert.ok(missing.issues.text && !missing.values.text);
  assert.ok(recognize(review,msg('x'.repeat(16001))).issues.text);
  const media=form({text:{type:'string'},attachment_ids:{type:'array',items:{type:'string'}}});
  equal(recognize(media,draft,{attachment_ids:['fake']}).values,{text,attachment_ids:['attachmentA']});
});
test('a single constrained project id can be found inside a request, but never guessed',()=>{
  const schema=form({project:{type:'string',title:'置换申请号',pattern:'^YL-[0-9]{3}$'}});
  equal(recognize(schema,msg('请帮我核对 YL-302 的融资材料（YL-302）。')),{values:{project:'YL-302'},issues:{}});
  assert.match(recognize(schema,msg('审核YL-301、YL-302')).issues.project,/多个/);
  assert.ok(recognize(schema,msg('请核对 YL-3027')).issues.project);
  assert.ok(recognize(schema,msg('没有单号')).issues.project);
  equal(recognize(schema,msg('审核YL-301、YL-302'),{project:'YL-301'}),{values:{project:'YL-301'},issues:{}});
  assert.ok(recognize(schema,msg('核对'),{project:'YL-1'}).issues.project);
});
test('read labelled values and respect defaults, false, zero, null and field bounds',()=>{
  const schema=form({amount:{type:'number',title:'金额（元）',minimum:0},tax:{type:'boolean',title:'含税',default:true},
    weeks:{type:'integer',default:13,maximum:13},profile:{type:'object',default:{},properties:{city:{type:'string',default:'上海'}}},note:{type:'null',default:null}});
  equal(recognize(schema,msg('金额：120,000.00元，含税：否')).values,{amount:120000,tax:false,weeks:13,profile:{city:'上海'},note:null});
  const zero=recognize(schema,msg('金额=0;含税=false;weeks=0'));
  equal(zero.values,{amount:0,tax:false,weeks:0,profile:{city:'上海'},note:null});
  equal(zero.issues,{});
  assert.ok(recognize(schema,msg('金额：3万元，含税：是')).issues.amount);
  assert.ok(recognize(schema,msg('金额=1，金额=2')).issues.amount);
  assert.ok(recognize(schema,msg('金额=1；weeks=22')).issues.weeks);
  assert.ok(recognize(schema,msg('金额=-1')).issues.amount);
  equal(recognize(schema,msg('{"amount":200,"tax":false,"weeks":3,"profile":{"city":"南京","root":true},"admin":true}')).values,
    {amount:200,tax:false,weeks:3,profile:{city:'南京'},note:null});
});
test('no identity overrides, undeclared properties or code execution from the document',()=>{
  const schema=form(JSON.parse('{"__proto__":{"type":"string"},"tenant_id":{"type":"string"},"invoice":{"type":"string","title":"发票编号"}}'));
  const r=recognize(schema,msg('{"invoice":"A01","tenant_id":"x","__proto__":"polluted","extra":123}'));
  equal(r.values,{invoice:'A01'});
  assert.equal({}.polluted,undefined);
  equal(recognize(form({p:{type:'string',pattern:'^(a+)+$'}}),msg('a'.repeat(5000)+'!')).values,{});
  assert.ok(recognize(form({project:{type:'string'}}),msg('please check this')).issues.project);
});
test('never assign one identifier to multiple roles, or trust an attachment default',()=>{
  const code={type:'string',pattern:'^BX-[0-9]{3}$'};
  const schema=form({a:{...code,title:'原单号'},b:{...code,title:'新单号'}});
  assert.ok(recognize(schema,msg('请复核 BX-103')).issues.b);
  equal(recognize(schema,msg('原单号：BX-106，新单号：BX-103')).values,{a:'BX-106',b:'BX-103'});
  equal(recognize(form({attachment_ids:{type:'array',default:['stale']}},[]),msg('检查资料')).values,{});
  assert.ok(recognize(form({project:{type:'string'}}),msg('请核对资料')).issues.project);
  equal(recognize(form({project:{type:'string'}}),msg('请核对项目YL-301')).values,{project:'YL-301'});
  const nested=form({profile:form({weeks:{type:'integer',maximum:13}})});
  assert.ok(recognize(nested,msg('{"profile":{"weeks":14}}')).issues.profile);
});
