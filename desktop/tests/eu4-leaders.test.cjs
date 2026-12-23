const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {installLeaders}=require('../electron/eu4-leaders.cjs');
test('EU4 player decisions preserve both presets and never replace an edited file', t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hexshift-leaders-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 installLeaders(root);
 installLeaders(root);
 const file=path.join(root,'hexshift_leaders/decisions/hexshift_leaders.txt');
 const script=fs.readFileSync(file,'utf8');
 for (const type of ['general','admiral']){
  const block=script.split('define_'+type+' = {')[1].split('}')[0];
  assert.deepEqual(block.match(/\d+/g),['9999','9999','9999',type==='general'?'9999':'30']);
 }
 assert.equal(script.match(/ai = no/g).length,4);
 assert.equal(script.match(/{/g).length,script.match(/}/g).length);
 fs.writeFileSync(file,'edited');
 assert.throws(()=>installLeaders(root));
 assert.equal(fs.readFileSync(file,'utf8'),'edited');
});
