const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const code = fs.readFileSync(path.resolve(__dirname,'../lib/report-files.ts'),'utf8');
const source = ts.transpileModule(code, {compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
}}).outputText;
const helpers = {};
new Function('exports',source)(helpers);
const {reportFiles} = helpers;
const doc = {id:'f1',run_id:'run1'};
const run = {id:'run1',presentations:[{files:[doc]},{files:[doc]}]};

test('a file is shown once and its reference is not copied into the written report',()=>{
  const {items,withoutIds} = reportFiles(run);
  assert.deepEqual(items,[doc]);
  const original = {files:['f1'],text:'每周收支'};
  assert.deepEqual(withoutIds(original),{text:'每周收支'});
  assert.deepEqual(original.files,['f1']);
  assert.deepEqual(withoutIds({artifact_ids:['f1']}),{});
});

test('the current list, including an empty list, takes precedence over embedded files',()=>{
  assert.deepEqual(reportFiles(run,[]).items,[]);
  const recent = {...doc,filename:'正式版.docx'};
  assert.deepEqual(reportFiles(run,[recent]).items,[recent]);
  const wrongRun={...run,id:'run2'};
  assert.deepEqual(reportFiles(wrongRun).items,[]);
  assert.deepEqual(reportFiles(wrongRun).withoutIds({files:['f1']}),{files:['f1']});
});

test('other objects and arbitrary business fields named files are retained',()=>{
  const {withoutIds} = reportFiles(run);
  for(const value of [undefined,null,'f1',['f1'],{files:['材料未提交']},{files:'f1'},
      {files:[]},{files:['f1','细节']},{files:[{id:'f1'}]},{data:{files:['f1']}}]){
    assert.deepEqual(withoutIds(value),value);
  }
});
