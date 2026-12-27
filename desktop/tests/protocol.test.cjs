const test=require('node:test');const assert=require('node:assert/strict');
const {validateRequest}=require('../electron/protocol.cjs');
test('live value edits require a complete playing session and an explicit target', () => {
  const edit = {id:'research_rate', game:'eu5', value:30, enabled:true, country:'KOR', processId:7, targetIndex:0};
  assert.deepEqual(validateRequest('setEnabled', edit).params, edit);
  for (const change of [{enabled:false}, {game:undefined}, {country:null}, {processId:0}, {targetIndex:0.5},
      {targetIndex:-1}, {targetIndex:64}, {value:Infinity}, {value:'12'}, {value:null}]) {
    assert.throws(() => validateRequest('setEnabled', {...edit, ...change}));
  }
  assert.equal(validateRequest('setEnabled', {id:'A10', enabled:false}).params.enabled, false);
});
test('allows only narrow engine API',()=>{assert.equal(validateRequest('apply',{id:'A1'}).method,'apply');for(const method of ['exec','launch','setGamePath','shutdown','__proto__'])assert.throws(()=>validateRequest(method,{}));});
test('rejects invalid payload and unsupported games',()=>{assert.throws(()=>validateRequest('snapshot',[]));assert.throws(()=>validateRequest('selectGame',{game:'online'}));assert.throws(()=>validateRequest('snapshot',{text:'x'.repeat(17000)}));});
