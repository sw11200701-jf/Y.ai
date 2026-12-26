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

test('one sentence fills only the fields named by this project',()=>{
  const schema=form({department:{type:'string',title:'申请部门'},amount:{type:'string',title:'报销金额（元）'},documents:{type:'string',title:'凭证情况'}});
  equal(recognize(schema,msg('市场部报销 1,280.00 元，凭证齐全。')),
    {issues:{},values:{department:'市场部',amount:'1280.00',documents:'齐全'}});
  equal(recognize(schema,msg('请核对研发部报销了 180 元，凭证待补充。')),
    {issues:{},values:{department:'研发部',amount:'180',documents:'待补充'}});
  equal(recognize(schema,msg('申请部门：运营部；报销金额：2,040.00 元；凭证情况：缺件')),
    {issues:{},values:{department:'运营部',amount:'2040.00',documents:'缺件'}});
  assert.ok(recognize(schema,msg('财务部和市场部报销 200 元，凭证齐全。')).issues.department);
  assert.ok(recognize(schema,msg('市场部报销 200 元，凭证齐全，凭证缺件。')).issues.documents);
  const mixed=msg('财务部报销 200 元，另有 80 元，凭证齐全。');
  assert.match(recognize(schema,mixed).issues.amount,/多笔/);
  equal(recognize(schema,mixed,{amount:'200'}).values,{amount:'200',department:'财务部',documents:'齐全'});
  for(const sample of ['不要报销 200 元','报销 0.9 万元','报销 60 到 70 元','报销金额：1.2 万元','报销金额：60至70元','报销 60 元或 70 元','我有60元','报销 1,20.00 元']){
    assert.ok(recognize(schema,msg(sample)).issues.amount,sample);
  }
});
test('shorthand never invents the meaning of two amount fields or changes a free text contract',()=>{
  const request='市场部报销 1,280.00 元，凭证齐全。';
  const ambiguous=form({before:{type:'number',title:'报销金额（元）'},after:{type:'number',title:'到账金额（元）'}});
  assert.equal(Object.keys(recognize(ambiguous,msg(request)).issues).length,2);
  equal(recognize(review,msg(request)),{issues:{},values:{text:request}});
  const interest=form({rate:{type:'number',title:'利率（%）'}});
  equal(recognize(interest,msg('利率 3.5%')).values,{rate:3.5});
});
test('charting chooses only like-for-like numeric series and ignores identifiers and subtotals',()=>{
  const {chartColumns}=load('components/answer-body.tsx');
  const rows=[['第 1 周','1,250.70','120'],['第 2 周','0','121'],['第 3 周','-832.44','122']];
  const cols=chartColumns(['期间','余额（万元）','交易编号'],rows);
  equal(cols,[{column:1,label:'余额（万元）',values:[1250.70,0,-832.44]}]);
  for(const last of ['—','+','1.20万美元','1,2','100元','30万','0002','31%','1e3','<b>5</b>','12abc']){
    equal(chartColumns(['期间','余额（万元）','序号'],[...rows.slice(0,2),['第 3 周',last,'122']]),[]);
  }
  equal(chartColumns(['期间','余额','币种'],rows),[]);
  equal(chartColumns(['期间','余额','余额'],rows),[]);
  equal(chartColumns(['机构','利率','序号'],[...rows.slice(0,2),['合计','200','121']]),[]);
  equal(chartColumns(['公司','利率'],[['甲','0.5%'],['乙','1.2％'],['丙','0.3%']]),
    [{column:1,label:'利率（%）',values:[0.5,1.2,0.3]}]);
});
test('saved report includes remaining business content, not private details or raw traces',()=>{
  const {answerText}=load('lib/workflow/history-values.ts',{'./labels':{fieldLabel:s=>'字段（'+s+'）'}});
  const txt=answerText({advice:'先核对凭证',amount:0,verified:false,request_id:'hidden',api_key:'private',rows:[{name:'报销',reasoning_content:'secret'}]});
  assert.match(txt,/金额：0/);
  assert.match(txt,/先核对凭证/);assert.match(txt,/报销/);assert.match(txt,/否/);
  assert.doesNotMatch(txt,/private|hidden|secret|reasoning_content/);
});

test('entry receipts distinguish a transport wrapper from new business information',()=>{
  const {entryReceipt,entries,humanField}=load('lib/workflow/history-values.ts',{'./labels':{fieldLabel:s=>'字段（'+s+'）'}});
  const input={prompt:'核对凭证',inputs:{}};
  const msg={type:'text',text:input.prompt,inputs:{},attachments:[],attachment_ids:[],capabilities:{requires_vision:false}};
  const output={...input,message:msg,query:{entity:'',periods:[],metric_codes:[],currency:'CNY',unit:'yuan',scope:'consolidated',batch_id:null}};
  assert.equal(entryReceipt(input,output),'已收到文字要求。');
  assert.equal(entryReceipt(input,{...output,message:{...msg,type:'mixed',attachments:[{}]}}),'已收到文字要求和 1 份附件。');
  assert.equal(entryReceipt(input,{...output,query:{entity:'测试公司'}}),'');
  assert.equal(entryReceipt(input,{...output,inputs:{金额:0}}),'');
  assert.equal(entryReceipt(input,{...output,amount:123}),'');
  assert.equal(entryReceipt(input,{...output,message:{...msg,text:'新要求'}}),'');
  assert.equal(entryReceipt(input,{message:{text:input.prompt}}),'');
  assert.equal(humanField('requires_vision',0),'需要识别图片');
  assert.ok(!entries(msg).some(([k])=>k==='attachments'));
  assert.ok(entries({attachments:[]}).some(([k])=>k==='attachments'));
});
