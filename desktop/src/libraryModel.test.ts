import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildLibrary,filterLibrary,sidebarGroups} from './libraryModel';
import type {DesktopOptions,LibraryInfo} from '../shared/types';

const sample:LibraryInfo={games:{eu4:{installed:true,lastPlayed:55,minutes:null}},extra:[
  {id:'steam_1',title:'A word',minutes:7,lastPlayed:84,installed:true},
  {id:'steam_2',title:'한글 게임',minutes:0,lastPlayed:null,installed:true},
]};
test('changing the EU5 game source updates available features and compatibility',()=>{
  const profile={steamBuild:'27086590',resourceIds:['A1','A5']};
  const data={games:{eu5:{installed:true,minutes:0,lastPlayed:null,profile,compatible:true,localCompatible:false}},extra:[]};
  assert.equal(buildLibrary(data,null,'').find(row=>row.id==='eu5')?.profile,profile);
  const options={customFiles:{eu5:'D:\\eu5.exe'},localGames:['eu5'],favorites:[]} as unknown as DesktopOptions;
  const local=buildLibrary(data,options,'').find(row=>row.id==='eu5')!;
  assert.equal(local.profile,undefined);
  assert.equal(local.incompatible,true);
});
test('favorite shelf does not duplicate entries or inherit per-game cheat states',()=>{
  const options={hiddenGames:['steam_2'],favorites:['eu4','steam_1'],librarySort:'recent',localGames:[],customFiles:{}} as unknown as DesktopOptions;
  const rows=buildLibrary(sample,options,'file:///games/');
  const groups=sidebarGroups(rows,options);
  assert.deepEqual(groups.favorites.map(x=>x.id),['steam_1','eu4']);
  assert.ok(!groups.others.some(x=>x.favorite||x.id==='steam_2'));
  assert.equal(rows.find(x=>x.id==='steam_1')?.supported,false);
  assert.equal(rows.find(x=>x.id==='steam_2')?.initials,'한게');
  assert.equal(rows.find(x=>x.id==='elden')?.supported,false);
  assert.equal(rows.find(x=>x.id==='eu4')?.supported,true);
  assert.equal(rows.find(x=>x.id==='steam_1')?.initials,'AW');
});
test('library search accepts names, abbreviations, genres and case-insensitive fragments',()=>{
  const rows=buildLibrary(sample,null,'');
  assert.deepEqual(filterLibrary(rows,'title',false,'  eU4 ').map(x=>x.id),['eu4']);
  assert.equal(filterLibrary(rows,'recent',false,'전략')[0].id,'eu4');
  assert.equal(filterLibrary(rows,'recent',false,'word')[0].id,'steam_1');
  assert.equal(filterLibrary(rows,'recent',false,'')[0].id,'steam_1');
  assert.equal(filterLibrary(rows,'recent',true,'').length,0);
  assert.equal(filterLibrary(rows,'recent',false,'한글')[0].id,'steam_2');
});
