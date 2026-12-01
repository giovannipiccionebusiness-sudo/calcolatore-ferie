const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{parseHTML}=require('linkedom');
const {document}=parseHTML('<html><body></body></html>');
const proto=Object.getPrototypeOf(document.createElement('dialog'));proto.showModal=function(){this.open=true;};proto.close=function(){this.open=false;this.dispatchEvent(new document.defaultView.Event('close'));};
const ctx={document,Object,Promise};vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/../document-classification.js','utf8').replace(/\bexport /g,'')+';globalThis.choose=chooseDocumentSection;globalThis.can=canReclassify',ctx);
const d={id:'fixture',category:'ferie',stage:'request',authorization:'approved',review_status:'verified',classification_version:2};
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 assert(ctx.can(d));assert(!ctx.can({...d,category:'presenze',stage:'final'}));let calls=[];
 let result=ctx.choose(d,{allowed:()=>true,save:async(...args)=>calls.push(args)});let dialog=document.querySelector('dialog');assert(dialog.textContent.includes('senza autorizzazione o verifica automatica'));const options=[...dialog.querySelectorAll('option')];assert(!options.some(o=>o.value==='ferie'));assert(options.some(o=>o.value==='legge104'));dialog.querySelector('select').querySelector('[value="legge104"]').selected=true;await dialog.querySelectorAll('button')[1].onclick();assert.equal(await result,true);assert.equal(calls.length,1);assert.equal(calls[0][1],'legge104');assert.equal(d.authorization,'approved');assert(!document.querySelector('dialog'));
 result=ctx.choose(d,{allowed:()=>true,save:async()=>{throw Error('Documento modificato');}});dialog=document.querySelector('dialog');await dialog.querySelectorAll('button')[1].onclick();assert.match(dialog.textContent,/Documento modificato/);assert(!dialog.querySelector('select').disabled);dialog.querySelector('button').onclick();assert.equal(await result,false);
 assert.equal(await ctx.choose(d,{allowed:()=>false,save:()=>{throw Error('forbidden')}}),false);assert(!document.querySelector('dialog'));
 console.log('PASS classification: approved requests can move, correct categories, no implicit decision, stale/error recovery, admin guard and cancel');
})().catch(e=>{console.error(e);process.exit(1)});
