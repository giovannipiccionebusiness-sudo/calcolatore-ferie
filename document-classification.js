export const documentSections={ferie:'Ferie',rol:'Permessi ROL',legge104:'Legge 104',malattia:'Malattia',congedo_parentale:'Congedo parentale'};
export const canReclassify=d=>d.stage==='request'&&Object.hasOwn(documentSections,d.category);

export function chooseDocumentSection(d,{allowed,save}){
 if(!allowed()||!canReclassify(d))return Promise.resolve(false);
 return new Promise(resolve=>{
  const previous=document.activeElement,dialog=document.createElement('dialog');dialog.className='app-confirm';
  const make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const title=make('h2','Cambia sezione'),context=make('p','Sezione attuale: '+documentSections[d.category]),label=make('label','Sposta in'),select=make('select');
  select.className='doc-select';select.setAttribute('aria-label','Sezione corretta');
  for(const [value,text] of Object.entries(documentSections)){if(value===d.category)continue;const option=make('option',text);option.value=value;select.append(option);}
  label.append(select);
  const explanation=make('p','Il file originale sarà conservato. Il documento tornerà in attesa nella nuova sezione, senza autorizzazione o verifica automatica. Eventuali esiti precedenti resteranno nello storico.'),error=make('p');error.setAttribute('role','status');
  const controls=make('div');controls.className='app-confirm-actions';const cancel=make('button','Annulla'),submit=make('button','Sposta senza approvare');cancel.type=submit.type='button';controls.append(cancel,submit);
  dialog.append(title,context,label,explanation,error,controls);let busy=false,settled=false;
  const finish=value=>{if(settled)return;settled=true;if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();resolve(value);};
  cancel.onclick=()=>finish(false);dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish(false);});dialog.addEventListener('close',()=>finish(false));
  submit.onclick=async()=>{if(busy)return;if(!allowed()){error.textContent='Accedi nuovamente come amministratore.';return;}busy=true;submit.disabled=cancel.disabled=select.disabled=true;error.textContent='Spostamento in corso…';
   try{await save(d,select.value);finish(true);}catch(e){error.textContent=e.message||'Spostamento non completato.';}finally{busy=false;submit.disabled=cancel.disabled=select.disabled=false;}
  };
  document.body.append(dialog);dialog.showModal();select.focus();
 });
}
