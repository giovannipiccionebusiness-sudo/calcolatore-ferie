import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('async function validateUploadSelection(a){'),app.indexOf('async function pick(a){'));
test('final replacement targets latest unreplaced final with real stage=final; duplicate first sends are refused',async()=>{
 let docs=[{id:'first',category:'presenze',stage:'final',created_at:'2026-12-29',replaces:null},{id:'latest',category:'presenze',stage:'final',created_at:'2026-12-30',replaces:'first'}],asserted;
 const api={from(){const q={select:()=>q,eq:()=>q,then:resolve=>resolve({data:docs,error:null})};return q;}};
 const sandbox={profile:{active:true,role:'worker',site:'N153'},session:{user:{id:'worker'}},sb:api,docs:[],Object,Date,Error,$:id=>({value:id==='month'?'2026-12':id==='workerWeek'?'2026-12-25':''}),weeklyKey:v=>v,readPresenceUploadWindow:async()=>({month:'2026-12'}),assertPresenceUploadMode:async(c,s)=>{asserted=s;}};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 await assert.rejects(sandbox.validateUploadSelection('final'),/Sostituisci foglio definitivo/);
 const selection=await sandbox.validateUploadSelection('final_replacement');assert.equal(selection.stage,'final');assert.equal(selection.replaces,'latest');assert.equal(selection.week,null);assert.equal(asserted.replaces,'latest');
 docs=[];await assert.rejects(sandbox.validateUploadSelection('final_replacement'),/Non risulta/);
 const first=await sandbox.validateUploadSelection('final');assert.equal(first.replaces,null);assert.equal(first.stage,'final');
 docs=[{id:'weekly',category:'presenze',stage:'weekly',week_ending:'2026-12-25',created_at:'2026-12-25'}];
 const weekly=await sandbox.validateUploadSelection('replacement');assert.equal(weekly.stage,'replacement');assert.equal(weekly.replaces,'weekly');
});
