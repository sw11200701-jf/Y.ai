const test = require('node:test');
const assert = require('node:assert/strict');
const compile = require('./test-module.cjs');
const {branchLayout,historyGraph,elapsed,stepState} = compile('lib/workflow/history-graph.ts');
const {readSteps,readOverview} = compile('lib/workflow/history-read.ts');
const {cleanValue,entries,humanValue,humanField,sameContent,remainingFields} = compile('lib/workflow/history-values.ts');
const {runFilters,runHref,approvalHref,runListPage,selectedRunAsset} = compile('lib/run-links.ts');
const {formatError} = compile('lib/errors.ts');
const plain = o => JSON.parse(JSON.stringify(o));
const signal = new AbortController().signal;
function record(nodes,edges=[]) {
  return {id:'r',status:'succeeded',workflow_snapshot:{nodes,edges}};
}
test('replay uses saved editor coordinates and branch handles, never the current draft', () => {
  const a = {id:'a',type:'start',ui:{position:{x:-9.125,y:456},label:'最初的名称'}};
  const b = {id:'b',type:'if_else',position:{x:391,y:103}};
  const c = {id:'c',type:'answer',config:{ui_position:{x:634,y:-120}}};
  const edge = {source:'b',target:'c',source_port:'true',target_port:'default'};
  const run = {...record([a,b,c],[edge,{source:'c',target:'missing'}]),request:{workflow:{nodes:[{id:'a',ui:{label:'新草稿'}}]}}};
  const before = JSON.stringify(run);
  const g = historyGraph(run,[],[]);
  assert.equal(g.steps[0].title,'最初的名称');
  assert.equal(g.positioned,3);
  assert.deepEqual(plain(g.steps.map(s=>s.position)),[a.ui.position,b.position,c.config.ui_position]);
  assert.deepEqual(plain(g.links),[edge]);
  assert.equal(JSON.stringify(run),before);
});
test('legacy editor defaults and missing snapshots are explicitly distinguished', () => {
  const old = historyGraph(record([{id:'a',type:'start'},{id:'b',type:'if_else'}]),[],[]);
  assert.equal(old.positioned,0);
  assert.deepEqual(plain(old.steps[1].position),{x:360,y:100});
  const g=historyGraph({id:'r'},[{type:'node.started',node_id:'q',sequence:5}],[]);
  assert.equal(g.hasGraph,false);
  assert.equal(g.links.length,0);
  assert.equal(g.steps[0].title,'处理步骤');
  assert.equal(historyGraph({id:'r'},[],[]).steps.length,0);
});
test('optional branch arrangement never changes saved positions and excludes a cyclic graph', () => {
  const nodes = ['one','two','three','four','five'].map(id => ({id,type:'template'}));
  const edges = [[0,1],[0,2],[1,3],[2,4]].map(([s,t])=>({source:nodes[s].id,target:nodes[t].id}));
  const view = historyGraph(record(nodes,edges),[],[],[]);
  const before = JSON.stringify(view);
  const layout = branchLayout(view);
  assert.equal(layout.size,5);
  assert.equal(layout.get('two').x, layout.get('three').x);
  assert.equal(layout.get('three').y, layout.get('five').y);
  assert(layout.get('four').x > layout.get('two').x);
  assert.equal(JSON.stringify(view), before);
  assert.equal(branchLayout({...view, positioned:5}),undefined);
  assert.equal(branchLayout({...view,links:[...edges,{source:'four',target:'one'}]}),undefined);
});
test('repeat passes and identical child IDs are kept separate from the outer graph', () => {
  const child = {id:'check',type:'llm',ui:{position:{x:40,y:50}}};
  const root = record([{id:'check',type:'start'},{id:'each',type:'iteration',config:{body:{nodes:[child],edges:[]}}}]);
  const traces = ['check','each[0].check','each[1].check'].map((node_id,i)=>({node_id,status:'succeeded',outputs:{value:i}}));
  const main = historyGraph(root,[],traces);
  assert.equal(main.steps.length,2);
  assert.deepEqual(plain(main.steps[1].rounds),[0,1]);
  for(const index of [0,1]) {
    const g = historyGraph(root,[],traces,[{id:'each',index}]);
    assert.equal(g.steps[0].trace.outputs.value,index+1);
    assert.deepEqual(plain(g.steps[0].position),child.ui.position);
  }
});
test('select an unresolved step and prefer the later event to a stale trace', () => {
  const r = {...record([{id:'a',type:'start'},{id:'b',type:'llm'}]),status:'outcome_unknown',error:{code:'OUTCOME_UNKNOWN',details:{node_id:'b'}}};
  const events = [{node_id:'b',sequence:10,type:'node.started'}];
  const g = historyGraph(r,events,[{node_id:'b',status:'succeeded',sequence:8,outputs:{text:'obsolete'}}]);
  assert.equal(g.attention.key,'b');
  assert.equal(g.focus.key,'b');
  assert.equal(g.attention.trace,undefined);
  assert.equal(stepState(g.attention.state),'结果待确认');
  assert.equal(elapsed({}), '');
});
test('an isolated node test never portrays other steps as having failed', () => {
  const r={...record([{id:'a',type:'start'},{id:'b',type:'llm'}]),execution_identity:{kind:'node_test',node_id:'b'}};
  const g=historyGraph(r,[],[{node_id:'b',status:'succeeded'}]);
  assert.equal(g.steps[0].state,'not_tested');
  assert.equal(g.focus.key,'b');
});
test('long trace pages retain the most recent receipt and require the same run', async () => {
  const calls=[];
  const steps=await readSteps(async path=>{
    calls.push(path);
    return {run_id:'r',last_sequence:calls.length,items:[{node_id:'a',sequence:3-calls.length}],has_more:calls.length===1};
  },'r',signal);
  assert.match(calls[1],/after=1&/);
  assert.equal(steps[0].sequence,2);
  await assert.rejects(readSteps(async()=>({run_id:'other',items:[]}),'r',signal),/不一致/);
  await assert.rejects(readSteps(async()=>({run_id:'r',items:[],has_more:true,last_sequence:0}),'r',signal),/没有读完/);
});
test('overview cursor is scoped to one run and handles both event API formats', async () => {
  const paths=[];
  const read=async path=>{paths.push(path);return {items:[{run_id:'r',sequence:1,type:'run.started'}],has_more:false};};
  const first=await readOverview(read,'r',signal,{id:'elsewhere',cursor:6,items:[{}]},false);
  assert.equal(first.items.length,1);
  assert.match(paths[0],/events\?after=0/);
  await readOverview(async path=>{paths.push(path);return {items:[],last_sequence:1};},'r',signal,first);
  assert.match(paths[1],/overview=true&after=1/);
  await assert.rejects(readOverview(async()=>({items:[{run_id:'other'}]}),'r',signal),/不一致/);
  const ac=new AbortController();ac.abort();
  await assert.rejects(readOverview(read,'r',ac.signal),{name:'AbortError'});
});
test('human fields preserve zero, false and nested answers without leaking private model or credential data', () => {
  const input={text:JSON.stringify({rows:[{amount:0,approved:false,reasoning_content:'secret'}],api_key:'secret'}),sealed_tool_turns:['secret']};
  assert.deepEqual(plain(cleanValue(input)),{text:{rows:[{amount:0,approved:false}]}});
  assert.equal(humanField('advice',0),'本项建议');
  assert.equal(humanField('unrecognized',2,'申请金额'),'申请金额');
  assert.equal(humanValue(false),'否');
  assert.equal(humanValue(0),'0');
  assert.deepEqual(plain(entries({amount:0,approved:false,request_id:'id'})),[['amount',0],['approved',false]]);
});
test('do not duplicate the headline or discard other terminal fields', () => {
  const value={text:'核对完成',advice:'需要复核',amount:0};
  assert.deepEqual(plain(remainingFields(value,[{text:'核对完成'}])),{advice:'需要复核',amount:0});
  assert.equal(sameContent({amount:0,b:false},{b:false,amount:0}),true);
  assert.equal(sameContent({b:true},{b:false}),false);
});
test('project, filter, and page survive an approval round trip without accepting a redirect', () => {
  const filters={status:'waiting_approval',query:'财务 & 核对'};
  const src=runHref({kind:'workflow',id:'wf'},'r',3,filters);
  const via=approvalHref('r',src+'&redirect=https://example.invalid');
  assert.equal(new URLSearchParams(via).get('page'),'approvals');
  assert.equal(via.includes('redirect'),false);
  assert.equal(runHref(selectedRunAsset(via),'r',runListPage(via),runFilters(via)),src);
});
test('unconfirmed operations never suggest resubmission or expose internals', () => {
  for(const code of ['OUTCOME_UNKNOWN','LEASE_LOST','REQUEST_OUTCOME_UNCONFIRMED','EFFECT_NOT_REPLAYABLE']) {
    const err=formatError({code,status:502,message:'Traceback 机密',request_id:'a'.repeat(32)});
    assert.match(err.message,/避免重复提交/);
    assert.doesNotMatch(err.message,/重试|Traceback|机密/);
    assert.equal(err.request_id,'a'.repeat(32));
  }
  assert.match(formatError({code:'OUTPUT_SCHEMA_MISMATCH'}).message,/必填/);
  assert.match(formatError({code:'MODEL_TIMEOUT'}).message,/时间/);
  assert.doesNotMatch(formatError({message:'Traceback 机密'}).message,/机密/);
  assert.equal(formatError({request_id:'invalid',code:'NOT_FOUND'}).request_id,undefined);
});
