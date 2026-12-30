export const documentSections={presenze:'Foglio presenze',ferie:'Ferie',rol:'Permessi ROL',legge104:'Legge 104',malattia:'Malattia',congedo_parentale:'Congedo parentale'};
export const canReclassify=d=>Object.hasOwn(documentSections,d.category);

export function chooseDocumentSection(d,{allowed,save}){
 if(!allowed()||!canReclassify(d))return Promise.resolve(false);
 return new Promise(resolve=>{
  const previous=document.activeElement,dialog=document.createElement('dialog');dialog.className='app-confirm';
  const make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const title=make('h2',d.category==='presenze'?'Cambia tipo o sezione':'Cambia sezione'),context=make('p','Sezione attuale: '+documentSections[d.category]+(d.category==='presenze'?' · '+(d.stage==='final'?'Definitivo mensile':'Settimanale'):'')),label=make('label','Sposta in'),select=make('select');
  select.className='doc-select';select.setAttribute('aria-label','Sezione corretta');
  for(const [value,text] of Object.entries(documentSections)){if(value===d.category&&value!=='presenze')continue;const option=make('option',text);option.value=value;select.append(option);}
  if(d.category==='presenze')select.value='presenze';
  label.append(select);
  const period=make('div'),month=make('p','Mese di riferimento: '+d.month),stageLabel=make('label','Tipo di foglio'),stage=make('select'),weekLabel=make('label','Settimana di riferimento'),week=make('select');
  stage.className=week.className='doc-select';stage.setAttribute('aria-label','Tipo di foglio presenze');week.setAttribute('aria-label','Settimana di riferimento');
  for(const [value,text] of [['','Scegli il tipo di foglio'],['weekly','Aggiornamento settimanale'],['final','Definitivo mensile']]){const o=make('option',text);o.value=value;stage.append(o);}
  const empty=make('option','Scegli la settimana');empty.value='';week.append(empty);
  const fmt=date=>date.toLocaleDateString('it-IT',{timeZone:'UTC'});
  for(let day=1;day<=31;day++){const friday=new Date(d.month+'-'+String(day).padStart(2,'0')+'T12:00:00Z');if(Number.isNaN(friday.getTime())||friday.toISOString().slice(0,7)!==d.month||friday.getUTCDay()!==5)continue;
   const start=new Date(friday),end=new Date(friday);start.setUTCDate(start.getUTCDate()-4);end.setUTCDate(end.getUTCDate()+2);
   const o=make('option',fmt(start)+' – '+fmt(end));o.value=friday.toISOString().slice(0,10);week.append(o);
  }
  if(d.category==='presenze'){stage.value=d.stage==='final'?'weekly':'final';}
  stageLabel.append(stage);weekLabel.append(week);period.append(month,stageLabel,weekLabel,make('p','Correzione amministrativa: puoi indicare una settimana del mese del documento, anche se il caricamento dei lavoratori è chiuso.'));
  const updatePeriod=()=>{period.hidden=select.value!=='presenze';weekLabel.hidden=stage.value!=='weekly';};select.onchange=stage.onchange=updatePeriod;updatePeriod();
  const explanation=make('p','Il file originale sarà conservato. Il documento tornerà in attesa nella sezione e nel tipo scelti, senza autorizzazione o verifica automatica. Eventuali esiti precedenti resteranno nello storico. Lo spostamento non recupera i settimanali già rimossi da una chiusura mensile completata.'),error=make('p');error.setAttribute('role','status');
  const controls=make('div');controls.className='app-confirm-actions';const cancel=make('button','Annulla'),submit=make('button','Sposta senza approvare');cancel.type=submit.type='button';controls.append(cancel,submit);
  dialog.append(title,context,label,period,explanation,error,controls);let busy=false,settled=false;
  const finish=value=>{if(settled)return;settled=true;if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();resolve(value);};
  cancel.onclick=()=>finish(false);dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish(false);});dialog.addEventListener('close',()=>finish(false));
  submit.onclick=async()=>{if(busy)return;if(!allowed()){error.textContent='Accedi nuovamente come amministratore.';return;}if(select.value==='presenze'&&(!stage.value||(stage.value==='weekly'&&!week.value))){error.textContent='Scegli il tipo di foglio e la settimana di riferimento.';return;}busy=true;submit.disabled=cancel.disabled=select.disabled=stage.disabled=week.disabled=true;error.textContent='Spostamento in corso…';
   try{await save(d,select.value,{stage:select.value==='presenze'?stage.value:'request',week_ending:select.value==='presenze'&&stage.value==='weekly'?week.value:null});finish(true);}catch(e){error.textContent=e.message||'Spostamento non completato.';}finally{busy=false;submit.disabled=cancel.disabled=select.disabled=stage.disabled=week.disabled=false;}
  };
  document.body.append(dialog);dialog.showModal();select.focus();
 });
}
