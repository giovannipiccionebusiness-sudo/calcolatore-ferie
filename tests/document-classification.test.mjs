import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../document-classification.js',import.meta.url),'utf8');
const {chooseDocumentSection}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
class Element{
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.events={};this.hidden=false;this.isConnected=true;}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(key,value){this[key]=value;}
 addEventListener(key,handler){this.events[key]=handler;}
 get value(){return this._value??(this.tag==='select'?this.children[0]?.value:'')??'';}
 set value(value){this._value=value;}
 showModal(){this.open=true;}
 close(){this.open=false;this.events.close?.();}
 remove(){this.isConnected=false;}
 focus(){}
}
function setup(){globalThis.document={activeElement:null,body:new Element('body'),createElement:tag=>new Element(tag)};}
function all(root,tag){return root.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...all(n,tag)]);}
function controls(){const dialog=document.body.children.at(-1),selects=all(dialog,'select'),buttons=all(dialog,'button');return {dialog,selects,cancel:buttons[0],submit:buttons[1]};}
test('weekly to final preserves category and clears week',async()=>{
 setup();let saved;const done=chooseDocumentSection({category:'presenze',stage:'weekly',month:'2026-11'},{allowed:()=>true,save:async(...a)=>{saved=a;}});
 const c=controls();assert.equal(c.selects[0].value,'presenze');assert.equal(c.selects[1].value,'final');
 await c.submit.onclick();assert.equal(await done,true);assert.equal(saved[1],'presenze');assert.deepEqual(saved[2],{stage:'final',week_ending:null});
});
test('final to weekly requires an explicit valid week; server failure leaves dialog open',async()=>{
 setup();let calls=0;const done=chooseDocumentSection({category:'presenze',stage:'final',month:'2026-11'},{allowed:()=>true,save:async()=>{calls++;if(calls===1)throw Error('Conflitto');}});
 const c=controls();assert.equal(c.selects[1].value,'weekly');await c.submit.onclick();assert.equal(calls,0);
 assert.deepEqual(c.selects[2].children.map(x=>x.value),['','2026-11-06','2026-11-13','2026-11-20','2026-11-27']);
 c.selects[2].value='2026-11-27';await c.submit.onclick();assert(c.dialog.open);assert(!c.submit.disabled);
 await c.submit.onclick();assert.equal(await done,true);assert.equal(calls,2);
});
test('cross-section classification remains available and non-admin cannot open',async()=>{
 setup();assert.equal(await chooseDocumentSection({category:'presenze'},{allowed:()=>false,save:()=>{throw Error('Unexpected');}}),false);
 const done=chooseDocumentSection({category:'ferie',stage:'request',month:'2026-11'},{allowed:()=>true,save:async()=>{}});
 const c=controls();assert(!c.selects[0].children.some(x=>x.value==='ferie'));c.cancel.onclick();assert.equal(await done,false);
});
