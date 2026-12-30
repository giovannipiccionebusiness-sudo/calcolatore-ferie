import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../presence-upload-browser.js',import.meta.url),'utf8');
const {workerPresenceUploads,showPresenceUploads}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const person={account_id:'a',person_key:'A',label:'ALFA ANNA',site:'N153'};
const base={category:'presenze',month:'2026-11',worker_id:'a',created_at:'2026-11-27T12:00:00Z',review_status:'verified',file_name:'foglio.pdf'};
const documents=[{...base,id:'weekly',stage:'weekly',week_ending:'2026-11-27'},
 {...base,id:'replacement',stage:'replacement',week_ending:'2026-11-27',replaces:'weekly'},
 {...base,id:'final',stage:'final'},
 {...base,id:'rejected',stage:'weekly',review_status:'rejected',week_ending:'2026-11-20'},
 {...base,id:'other-person',stage:'final',worker_id:'b'},
 {...base,id:'other-month',stage:'final',month:'2026-10'},
 {...base,id:'request',category:'ferie',stage:'request'},
 {...base,id:'delegate',worker_id:null,recipient_person_key:'D',stage:'final'}];
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.isConnected=true;}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(key,value){this[key]=value;}
 addEventListener(key,handler){this.events[key]=handler;}
 showModal(){this.open=true;}
 close(){if(!this.open)return;this.open=false;this.events.close?.();}
 remove(){this.isConnected=false;}
 focus(options){this.lastFocus=options;}
}
const all=(root,tag)=>root.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...all(n,tag)]);
const text=root=>root.textContent+root.children.map(text).join(' ');
function setup(){const origin=new Element('button');origin.scrollTop=180;globalThis.document={activeElement:origin,body:new Element('body'),createElement:tag=>new Element(tag)};return origin;}
test('uploads cover weekly/replacement/final, including rejected and superseded, for selected worker and month only',()=>{
 assert.deepEqual(workerPresenceUploads(documents,person,'2026-11').map(d=>d.id).sort(),['final','rejected','replacement','weekly']);
 assert.deepEqual(workerPresenceUploads(documents,{person_key:'D'},'2026-11').map(d=>d.id),['delegate']);
 assert.deepEqual(workerPresenceUploads(documents,{},'2026-11'),[]);
});
test('popup groups all uploads and opening a file leaves popup and source state intact',()=>{
 const origin=setup();let opened=[],closed=0;const popup=showPresenceUploads({documents,person,month:'2026-11',allowed:()=>true,openDocument:(file,parent)=>opened.push([file.id,parent]),weekLabel:w=>w,onClose:()=>closed++});
 assert(popup.open);assert.match(text(popup),/Settimanali · 3/);assert.match(text(popup),/Definitivi mensili · 1/);assert.match(text(popup),/Sostituito/);assert.match(text(popup),/Respinto/);
 const buttons=all(popup,'button'),open=buttons.find(b=>b.textContent==='Apri foglio');
 open.onclick();assert.equal(opened.length,1);assert.equal(opened[0][1],popup);assert(popup.open);assert.equal(origin.scrollTop,180);
 buttons.find(b=>b.textContent==='← Torna all’elenco lavoratori').onclick();assert(!popup.open);assert.equal(closed,1);assert.deepEqual(origin.lastFocus,{preventScroll:true});assert.equal(origin.scrollTop,180);
 open.onclick();assert.equal(opened.length,1);
});
test('no uploads shows separate empty states; revoked access prevents opening',()=>{
 setup();let allowed=true,opened=0;
 const empty=showPresenceUploads({documents:[],person,month:'2026-11',allowed:()=>allowed,openDocument:()=>opened++,weekLabel:w=>w});
 assert.match(text(empty),/Nessun foglio settimanale/);assert.match(text(empty),/Nessun definitivo mensile/);
 const popup=showPresenceUploads({documents,person,month:'2026-11',allowed:()=>allowed,openDocument:()=>opened++,weekLabel:w=>w});
 allowed=false;all(popup,'button').find(b=>b.textContent==='Apri foglio').onclick();assert.equal(opened,0);
 assert.equal(showPresenceUploads({documents,person,month:'2026-11',allowed:()=>allowed}),null);
});
