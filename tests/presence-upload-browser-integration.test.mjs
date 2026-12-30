import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
class Element{
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.events={};this.dataset={};this._value=undefined;this.className='';this.isConnected=true;this.classList={add:(name)=>{this.className+=' '+name;},toggle:()=>{}};}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 prepend(node){node.parent=this;this.children.unshift(node);}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 setAttribute(key,value){this[key]=value;}
 addEventListener(key,handler){this.events[key]=handler;}
 get value(){return this._value??(this.tag==='select'?this.children[0]?.value:'')??'';}
 set value(value){this._value=value;}
 get options(){return this.children;}
 showModal(){this.open=true;}
 close(){if(!this.open)return;this.open=false;this.events.close?.();}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
 focus(){}
}
const all=(root,tag)=>root.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...all(n,tag)]);
const button=(root,text)=>all(root,'button').find(n=>n.textContent===text);
test('worker upload browser returns to identical filtered/scrolled list and session clear closes both dialogs',async()=>{
 const root=new Element('div'),document={activeElement:null,body:new Element('body'),head:new Element('head'),createElement:t=>new Element(t),getElementById:()=>root};
 const docs=[{id:'weekly',worker_id:'a',category:'presenze',stage:'weekly',month:'2026-11',week_ending:'2026-11-27',created_at:'2026-11-27',review_status:'verified',file_name:'weekly.pdf'},
 {id:'final',worker_id:'a',category:'presenze',stage:'final',month:'2026-11',created_at:'2026-11-30',review_status:'pending',file_name:'final.pdf'}];
 let allowed=true,downloaded=[],preview=null,consultations=0,moves=[],mode='cancel';
 const api={from(table){const filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q;},order:()=>q,range:async()=>({data:table==='documents'?docs.filter(d=>filters.every(([k,v])=>d[k]===v)):[],error:null})};return q;}};
 const sandbox={document,console,Intl,Date,Map,Set,Array,Number,String,Error,AbortSignal,SUPABASE_URL:'fixture',SUPABASE_ANON_KEY:'fixture',localStorage:{},
 Option:function(t,v){const n=new Element('option',t);n.value=v;return n;},
 employmentFor:()=>null,ceasedBefore:()=>false,remoteMarkKey:(id,p)=>id+p,syncConsultations:async()=>({marks:new Set()}),saveConsultation:async()=>{consultations++;},
 fetch:async()=>({ok:true,json:async()=>({people:[{account_id:'a',person_key:'A',surname:'ALFA',given_name:'ANNA',site:'N153'}]})}),
 downloadDocument:async(c,d)=>{downloaded.push(d.id);return {};},
 showDocument:async(load,options)=>{preview=new Element('dialog');preview.showModal();options.onOpen(preview);preview.navigation=options.navigation;await load();}};
 vm.createContext(sandbox);
 for(const file of ['quick-presence-core.js','presence-upload-browser.js','quick-presence.js']){
  const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
  const body=source.replace(/^import .*;$/mg,'').replace(/\bexport /g,'');
  vm.runInContext(file==='presence-upload-browser.js'?'(function(){'+body+';globalThis.showPresenceUploads=showPresenceUploads;})();':body,sandbox);
 }
 const quick=sandbox.createQuickPresence({client:()=>api,getSession:()=>({user:{id:'admin'},access_token:'fixture'}),allowed:()=>allowed,reclassifyDocument:async file=>{moves.push(file.id);if(mode==='cancel')return null;if(mode==='error')throw Error('Conflitto');return {...file,category:mode==='section'?'malattia':'presenze',stage:mode==='section'?'request':'final',week_ending:null,review_status:'pending',classification_version:2};}});
 quick.setWorkers([]);await quick.selectScope({month:'2026-11',period:'final',filter:'all'});
 const list=root.children[0].children.at(-1),first=list.children[0],search=all(root,'input').find(x=>x.type==='search');list.scrollTop=321;search.value='ALFA';
 button(root,'📂 Vedi caricamenti').onclick();let popup=document.body.children.at(-1);assert(popup.open);
 const fileButtons=all(popup,'button').filter(x=>x.textContent==='Apri foglio');assert.equal(fileButtons.length,2);
 await fileButtons[0].onclick();assert.deepEqual(downloaded,['weekly']);assert(popup.open);button(preview.navigation,'← Torna ai caricamenti').onclick();assert(!preview.open);assert(popup.open);
 button(popup,'← Torna all’elenco lavoratori').onclick();assert(!popup.open);assert.equal(list.children[0],first);assert.equal(list.scrollTop,321);assert.equal(search.value,'ALFA');assert.equal(consultations,0);
 button(root,'📂 Vedi caricamenti').onclick();popup=document.body.children.at(-1);await all(popup,'button').find(x=>x.textContent==='Apri foglio').onclick();assert(preview.open);
 // The command cancels and fails without losing the open preview.
 const move=button(preview.navigation,'Sposta documento');assert(move);await move.onclick();assert(preview.open);assert(popup.open);assert.equal(moves.length,1);
 mode='error';await move.onclick();assert(preview.open);assert(popup.open);assert(!move.disabled);assert.equal(moves.length,2);
 // A successful move updates local file types/counters and returns to this worker's uploads.
 mode='save';await move.onclick();assert(!preview.open);assert(!popup.open);popup=document.body.children.at(-1);assert(popup.open);
 const summaries=all(popup,'h3').map(n=>n.textContent);assert.deepEqual(summaries,['Settimanali · 0','Definitivi mensili · 2']);
 assert.equal(list.scrollTop,321);assert.equal(search.value,'ALFA');assert.equal(consultations,0);
 await all(popup,'button').find(x=>x.textContent==='Apri foglio').onclick();assert(preview.open);
 mode='section';await button(preview.navigation,'Sposta documento').onclick();assert(!preview.open);assert(!popup.open);popup=document.body.children.at(-1);assert(popup.open);
 assert.deepEqual(all(popup,'h3').map(n=>n.textContent),['Settimanali · 0','Definitivi mensili · 1'],'moving to illness removes the file from attendance uploads');
 await all(popup,'button').find(x=>x.textContent==='Apri foglio').onclick();assert(preview.open);
 allowed=false;quick.clear();assert(!popup.open);assert(!preview.open);assert.equal(consultations,0);
});
