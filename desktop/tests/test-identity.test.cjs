const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {testIdentity} = require('../electron/test-identity.cjs');
const {appIdentity} = require('../electron/app-identity.cjs');
test('integrated app uses original settings and keeps test data separate', () => {
  const main = appIdentity('C:/fixture/Local');
  assert.equal(main.name, 'HEXSHIFT');
  assert.equal(main.dataRoot, path.join('C:/fixture/Local', 'HEXSHIFT', 'data'));
  assert.notEqual(main.userData, testIdentity('C:/fixture/Local').userData);
});
test('test profile and Chromium single-instance namespace are separate from stable', () => {
  const id = testIdentity('C:/fixture/Local');
  assert.equal(id.name, 'HEXSHIFT-test');
  assert.equal(id.dataRoot, path.join('C:/fixture/Local', 'HEXSHIFT-test', 'data'));
  assert.equal(id.userData, path.join('C:/fixture/Local', 'HEXSHIFT-test', 'chromium'));
  assert.notEqual(id.dataRoot, path.join('C:/fixture/Local', 'HEXSHIFT', 'data'));
});

test('legacy preferences migrate once and exclude logs',t=>{
  const fs=require('node:fs'), os=require('node:os');
  const local=fs.mkdtempSync(path.join(os.tmpdir(),'hexshift-profile-'));
  t.after(()=>fs.rmSync(local,{recursive:true,force:true}));
  const old=path.join(local,'YhCheat','data'), current=appIdentity(local);
  const {migrateSettings}=require('../electron/app-identity.cjs');
  fs.mkdirSync(old,{recursive:true});
  fs.writeFileSync(path.join(old,'settings.json'),'{"key":"Shift+Num1"}');
  fs.writeFileSync(path.join(old,'desktop.log'),'fixture');
  migrateSettings(current);
  const settings=path.join(current.dataRoot,'settings.json');
  assert.deepEqual(fs.readdirSync(current.dataRoot),['settings.json']);
  assert.equal(JSON.parse(fs.readFileSync(settings)).key,'Shift+Num1');
  fs.writeFileSync(settings,'{}');migrateSettings(current);
  assert.equal(fs.readFileSync(settings,'utf8'),'{}');
  assert.equal(JSON.parse(fs.readFileSync(path.join(old,'settings.json'))).key,'Shift+Num1');
});
