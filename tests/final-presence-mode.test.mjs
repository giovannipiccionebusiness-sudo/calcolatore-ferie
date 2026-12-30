import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=(await readFile(new URL('../presence-upload-mode.js',import.meta.url),'utf8')).replace(/^import .*;$/mg,'').replace(/\bexport /g,'');
class Element{
 constructor(){this.children=[];this.value='';this.hidden=true;this.disabled=false;this.events={};this.style={};this.parentElement={before(){}};this.classList={toggle(){}};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 after(){}
 setAttribute(key,value){this[key]=value;}
 addEventListener(key,handler){this.events[key]=handler;}
 querySelector(){return new Element();}
}
function setup(){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 let window={mode:'weekly',month:'2026-12',week:'2026-12-25',today:'2026-12-30',message:'weekly'},exists=false,error=false;
 const api={rpc:async()=>({data:window,error:error?Error('offline'):null}),from(){const q={select:()=>q,eq:()=>q,in:()=>q,limit:async()=>({data:exists?[{id:'one'}]:[],error:null})};return q;}};
 const sandbox={document:{getElementById:get,createElement:()=>new Element(),head:new Element(),addEventListener(){}},window:{addEventListener(){}},setInterval(){},Intl,Date,Promise,Error,appConfirm:async()=>true};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 const ui=sandbox.createPresenceUploadMode({client:()=>api,getSession:()=>({user:{id:'worker'}}),getProfile:()=>({active:true,role:'worker',site:'N153'})});
 return {sandbox,ui,get,setWindow:w=>{window=w;},setExists:v=>{exists=v;},setError:v=>{error=v;},api};
}
test('only active card is shown, and final replacement follows existing upload and server date',async()=>{
 const x=setup();await x.ui.refreshWorker();assert(!x.get('presenceWeeklyCard').hidden);assert(x.get('presenceFinalCard').hidden);assert(!x.get('updateSheet').disabled);assert(x.get('replaceSheet').disabled);
 x.setExists(true);await x.ui.refreshWorker();assert(x.get('updateSheet').disabled);assert(!x.get('replaceSheet').disabled);
 x.setExists(false);
 x.setWindow({mode:'final',month:'2026-12',today:'2026-12-31',message:'final'});await x.ui.refreshWorker();
 assert(x.get('presenceWeeklyCard').hidden);assert(!x.get('presenceFinalCard').hidden);assert(!x.get('finalSheet').disabled);assert(x.get('replaceFinalSheet').hidden);
 x.setExists(true);await x.ui.refreshWorker();assert(x.get('finalSheet').disabled);assert(!x.get('replaceFinalSheet').hidden);assert(!x.get('replaceFinalSheet').disabled);
 x.setWindow({mode:'final',month:'2026-12',today:'2027-01-01',message:'previous month'});await x.ui.refreshWorker();assert(x.get('replaceFinalSheet').disabled);assert.match(x.get('finalReplacementHelp').textContent,/scaduto/);
 x.setWindow({mode:'weekly',month:'2027-01',week:'2027-01-08',today:'2027-01-08',message:'next week'});x.setExists(false);await x.ui.refreshWorker();assert(!x.get('updateSheet').disabled);assert(x.get('replaceSheet').disabled);
 x.setWindow({mode:'closed',month:'2027-01',today:'2027-01-02',message:'closed'});await x.ui.refreshWorker();assert(x.get('presenceWeeklyCard').hidden);assert(x.get('presenceFinalCard').hidden);
 x.setError(true);await x.ui.refreshWorker();assert(x.get('presenceWeeklyCard').hidden);assert(x.get('presenceFinalCard').hidden);
});
test('a saved replacement cannot bypass the deadline at send time',async()=>{
 const x=setup();x.setWindow({mode:'final',month:'2026-12',today:'2027-01-01',message:'previous month'});
 await assert.rejects(x.sandbox.assertPresenceUploadMode(x.api,{site:'N153',category:'presenze',stage:'final',month:'2026-12',replaces:'previous'}),/ultimo giorno/);
 await x.sandbox.assertPresenceUploadMode(x.api,{site:'N153',category:'presenze',stage:'final',month:'2026-12',replaces:null});
});
