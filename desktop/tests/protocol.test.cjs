const test=require('node:test');const assert=require('node:assert/strict');
const {validateRequest}=require('../electron/protocol.cjs');
test('allows only narrow engine API',()=>{assert.equal(validateRequest('apply',{id:'A1'}).method,'apply');for(const method of ['exec','launch','setGamePath','shutdown','__proto__'])assert.throws(()=>validateRequest(method,{}));});
test('rejects invalid payload and unsupported games',()=>{assert.throws(()=>validateRequest('snapshot',[]));assert.throws(()=>validateRequest('selectGame',{game:'online'}));assert.throws(()=>validateRequest('snapshot',{text:'x'.repeat(17000)}));});
