const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
export function workerPresenceUploads(documents,person,month){
 return documents.filter(d=>d.category==='presenze'&&d.month===month&&['weekly','replacement','final'].includes(d.stage)
  &&(person.account_id?d.worker_id===person.account_id:!!person.person_key&&d.recipient_person_key===person.person_key))
 .sort((a,b)=>(b.week_ending||'').localeCompare(a.week_ending||'')||(b.created_at||'').localeCompare(a.created_at||'')||b.id.localeCompare(a.id));
}
export function showPresenceUploads({documents,person,month,allowed,openDocument,weekLabel,onClose=()=>{}}){
 if(!allowed())return null;
 const previous=document.activeElement,dialog=el('dialog'),head=el('header'),heading=el('div'),title=el('h2','Caricamenti di '+person.label),context=el('p','Fogli presenze · '+month+' · '+person.site),close=el('button','✕'),body=el('div'),footer=el('footer'),back=el('button','← Torna all’elenco lavoratori');
 dialog.className='qp-uploads-dialog';dialog.setAttribute('aria-label','Caricamenti presenze di '+person.label);
 close.type=back.type='button';close.setAttribute('aria-label','Torna all’elenco lavoratori');close.onclick=back.onclick=()=>dialog.close();
 heading.append(title,context);head.append(heading,close);body.className='qp-uploads-body';footer.append(back);
 const files=workerPresenceUploads(documents,person,month),replaced=new Set(files.map(d=>d.replaces).filter(Boolean));
 body.append(el('p','Sono mostrati tutti i caricamenti del mese scelto, anche se manca il foglio nel periodo filtrato. Aprire un file non lo segna come consultato.'));
 for(const [label,stages]of [['Settimanali',['weekly','replacement']],['Definitivi mensili',['final']]]){
  const group=el('section'),items=files.filter(d=>stages.includes(d.stage));group.append(el('h3',label+' · '+items.length));
  if(!items.length)group.append(el('p','Nessun '+(label==='Settimanali'?'foglio settimanale':'definitivo mensile')+' caricato per questo mese.'));
  for(const file of items){
   const item=el('article'),name=el('strong',file.stage==='final'?'Definitivo mensile':file.week_ending?weekLabel(file.week_ending):'Settimana non indicata'),details=el('p',file.file_name+' · '+new Date(file.created_at).toLocaleString('it-IT'));
   const state=el('small',(replaced.has(file.id)?'Sostituito · ':file.stage==='replacement'?'Sostituzione · ':'')+(file.review_status==='verified'?'Verificato':file.review_status==='rejected'?'Respinto':'Da verificare')),open=el('button','Apri foglio');
   open.type='button';open.onclick=()=>{if(allowed()&&dialog.open)openDocument(file,dialog);};
   item.append(name,details,state,open);group.append(item);
  }
  body.append(group);
 }
 dialog.append(head,body,footer);dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true});onClose();},{once:true});
 document.body.append(dialog);dialog.showModal();close.focus({preventScroll:true});return dialog;
}
