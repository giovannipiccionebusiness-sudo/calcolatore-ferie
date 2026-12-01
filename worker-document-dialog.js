const $=id=>document.getElementById(id);
let dialog,form,choices,title,back,trigger;
const labels={ferie:'Richiesta ferie',rol:'Richiesta ROL',legge104:'Permessi Legge 104',malattia:'Comunicazione malattia',congedo_parentale:'Congedo parentale'};
function step(category){
 const selected=Object.hasOwn(labels,category);choices.hidden=selected;form.hidden=!selected;back.hidden=!selected;title.textContent=selected?labels[category]:'Cosa vuoi caricare?';
 if(selected){$('docType').value=category;$('uploadOther').textContent=category==='congedo_parentale'?'Scansiona o carica tutte le pagine':'Scansiona o carica modulo firmato';}
}
export function openWorkerDocumentDialog(category){
 if(!dialog)return;for(const panel of document.querySelectorAll('#workerArea details.worker-section'))panel.open=false;
 step(category);if(!dialog.open)dialog.showModal();(category?$('docNote'):choices.querySelector('button'))?.focus();
}
export function closeWorkerDocumentDialog(){dialog?.close();}
export function installWorkerDocumentDialog(){
 if(dialog||!$('workerOtherPanel'))return;
 const panel=$('workerOtherPanel');trigger=panel.querySelector('summary');form=panel.querySelector('.worker-menu-content');
 const make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 dialog=make('dialog');dialog.id='workerDocumentDialog';dialog.className='worker-document-dialog';dialog.setAttribute('aria-labelledby','workerDocumentTitle');
 const header=make('header');title=make('h2','Cosa vuoi caricare?');title.id='workerDocumentTitle';const close=make('button','Chiudi');close.type='button';close.onclick=closeWorkerDocumentDialog;header.append(title,close);
 choices=make('div');choices.className='worker-document-choices';choices.append(make('p','Seleziona il tipo di documento.'));
 for(const [category,label] of Object.entries(labels)){const b=make('button',label);b.type='button';b.dataset.documentCategory=category;b.onclick=()=>openWorkerDocumentDialog(category);choices.append(b);}
 back=make('button','Cambia tipo di documento');back.type='button';back.className='worker-document-back';back.onclick=()=>openWorkerDocumentDialog();
 const typeLabel=form.querySelector('label[for="docType"]');if(typeLabel)typeLabel.hidden=true;$('docType').hidden=true;
 dialog.append(header,choices,back,form);document.body.append(dialog);
 trigger.setAttribute('aria-haspopup','dialog');trigger.onclick=e=>{e.preventDefault();openWorkerDocumentDialog();};
 dialog.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus({preventScroll:true});});
 const style=make('style');style.textContent=`.worker-document-dialog{box-sizing:border-box;width:min(560px,calc(100vw - 20px));max-height:92dvh;padding:0;border:0;border-radius:20px;background:#fff;color:#173f3a;overflow:auto}.worker-document-dialog::backdrop{background:#102d3299}.worker-document-dialog header{display:flex;align-items:center;gap:12px;padding:16px;border-bottom:1px solid #d5e6e1;position:sticky;top:0;background:#fff;z-index:1}.worker-document-dialog h2{flex:1;margin:0;font:700 20px system-ui}.worker-document-dialog button{font:600 16px system-ui;min-height:44px;cursor:pointer}.worker-document-dialog header button,.worker-document-back{border:1px solid #b5ded2;border-radius:10px;padding:8px 12px;color:#075d52;background:#eff9f6}.worker-document-choices{padding:16px}.worker-document-choices p{margin:0 0 12px;font-size:16px}.worker-document-choices button{display:block;width:100%;margin:8px 0;padding:14px;text-align:left;border:1px solid #cfe4df;border-radius:12px;background:#f4faf7;color:#075d52}.worker-document-dialog .worker-menu-content{padding:0 16px 18px}.worker-document-back{margin:12px 16px}.worker-document-dialog [hidden]{display:none!important}.worker-document-dialog .doc-button{margin:12px 0}.worker-document-dialog .doc-muted{font-size:14px;line-height:1.45}.worker-document-dialog .doc-input,.worker-document-dialog .doc-select{box-sizing:border-box}.worker-document-dialog .doc-toolbar{gap:6px}.worker-document-dialog .doc-toolbar button{width:auto;flex:1 1 140px;margin:0;padding:9px}`;document.head.append(style);step();
}
