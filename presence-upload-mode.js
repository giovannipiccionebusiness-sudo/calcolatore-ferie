import {appConfirm} from './app-dialog.js?v=37';
export async function readPresenceUploadWindow(client,site){
 const {data,error}=await client.rpc('get_presence_upload_window',{p_site:site});if(error)throw error;if(!data||!['weekly','final','closed'].includes(data.mode))throw Error('Calendario caricamenti non disponibile. Riprova.');return data;
}
export async function readPresenceUploadMode(client,site,month){const w=await readPresenceUploadWindow(client,site);return w.mode==='final'&&w.month===month;}
export const finalReplacementAllowed=w=>w?.mode==='final'&&/^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(w.today||'')&&w.today.slice(0,7)===w.month;
export async function assertPresenceUploadMode(client,selection){
 if(selection.category!=='presenze')return;
 const w=await readPresenceUploadWindow(client,selection.site);if(w.mode==='closed')throw Error(w.message);
 if(selection.month!==w.month)throw Error('Per questo caricamento è consentito solo il mese '+w.month+'.');
 if(selection.stage==='final'&&selection.replaces&&!finalReplacementAllowed(w))throw Error('La sostituzione del definitivo è consentita solo fino all’ultimo giorno del mese di riferimento.');
 if(w.mode==='final'&&selection.stage!=='final')throw Error(w.message);
 if(w.mode==='weekly'&&(selection.stage==='final'||(selection.week_ending||selection.week)!==w.week))throw Error(w.message);
}
export function createPresenceUploadMode({client,getSession,getProfile,isUploading=()=>false,onAnnounce=()=>{}}){
 const $=id=>document.getElementById(id),el=(t,text)=>{const e=document.createElement(t);if(text)e.textContent=text;return e;};
 const duplicateStyle=el('style');duplicateStyle.textContent='#updateSheet.weekly-upload-exists,#finalSheet.final-upload-exists{opacity:.5;cursor:not-allowed;background:#dce7e2;color:#536c62}';document.head.append(duplicateStyle);
 const panel=el('section');panel.id='presenceUploadMode';panel.className='card';panel.hidden=true;const title=el('h2','Modalità caricamento presenze'),scope=el('p'),state=el('p'),weekly=el('button','Solo foglio settimanale'),final=el('button','Solo mensile definitivo'),result=el('p'),refresh=el('button','Aggiorna modalità'),announce=el('button','Avvisa i lavoratori: mensile aperto');announce.hidden=true;for(const b of [weekly,final,refresh,announce]){b.type='button';b.className='doc-button outline';}state.setAttribute('role','status');result.setAttribute('role','status');const actions=el('div');actions.className='doc-toolbar';actions.append(weekly,final,refresh,announce);panel.append(title,el('p','Le due modalità sono alternative. Puoi aprire il mensile quando decidi tu e riaprire i settimanali se necessario. La scelta vale per il mese e i CDC selezionati, anche per gli invii per un collega. Il giorno 1 è aperto solo il definitivo del mese precedente. Dal 2 si attende il primo venerdì utile. Ogni settimanale è caricabile dal venerdì al giovedì successivo; gli altri periodi sono bloccati (ora italiana).'),scope,state,actions,result);$('deliveryList').parentElement.before(panel);
 const hint=el('p');hint.id='presenceUploadModeHint';hint.className='doc-muted';hint.setAttribute('role','status');$('presenceDialog').querySelector('.presence-intro').after(hint);
 let adminGeneration=0,workerGeneration=0,rows=[],scopeMonth='',scopeSite='',saving=false;
 const admin=()=>getSession()&&getProfile()?.active&&getProfile()?.role==='admin';const worker=()=>getSession()&&getProfile()?.active&&getProfile()?.role==='worker';
 const sites=()=>scopeSite?[scopeSite]:['N148','N153','N154'];
 async function refreshAdmin(){const n=++adminGeneration;panel.hidden=!admin();if(!admin())return;const actor=getSession().user.id,month=$('adminMonth').value,site=$('adminSite').value;weekly.disabled=final.disabled=true;state.textContent='Caricamento modalità…';scope.textContent='Mese: '+month+' · '+(site||'Tutti i CDC');try{const r=await client().from('presence_upload_modes').select('site,month,final_only,version').eq('month',month);if(r.error)throw r.error;if(n!==adminGeneration||!admin()||actor!==getSession()?.user.id)return;rows=r.data||[];const calendars=await Promise.all((site?[site]:['N148','N153','N154']).map(s=>readPresenceUploadWindow(client(),s)));if(n!==adminGeneration||!admin()||actor!==getSession()?.user.id)return;scopeMonth=month;scopeSite=site;const active=calendars.map(w=>w.mode==='final'&&w.month===month),allFinal=active.every(Boolean),allWeekly=calendars.every(w=>w.mode==='weekly'&&w.month===month);state.textContent=allFinal?'Attivo: solo mensile definitivo. Settimanali disattivati.':allWeekly?'Attivo: solo settimanale. Mensile definitivo disattivato.':'Calendario automatico o modalità diverse tra i CDC selezionati.';weekly.disabled=saving||allWeekly;final.disabled=saving||allFinal;state.textContent+=' '+[...new Set(calendars.map(w=>w.message))].join(' ');const editable=calendars.every(w=>w.mode!=='closed'&&w.today?.slice(8)!=='01'&&w.today?.slice(0,7)===month);weekly.disabled=weekly.disabled||!editable;final.disabled=final.disabled||!editable;announce.hidden=!allFinal;announce.disabled=saving;weekly.setAttribute('aria-pressed',String(allWeekly));final.setAttribute('aria-pressed',String(allFinal));}catch(e){if(n===adminGeneration)state.textContent='Modalità non disponibile: '+e.message;}}
 async function setMode(finalOnly){if(!admin()||saving||scopeMonth!==$('adminMonth').value||scopeSite!==$('adminSite').value){await refreshAdmin();return;}const actor=getSession().user.id,n=adminGeneration,month=scopeMonth,site=scopeSite,versions=Object.fromEntries(sites().map(s=>[s,rows.find(r=>r.site===s)?.version||0]));if(!await appConfirm((finalOnly?'Consentire solo il foglio mensile definitivo e chiudere i settimanali?':'Consentire solo il foglio settimanale e disattivare il mensile definitivo?')+'\nMese: '+month+' · '+(site||'Tutti i CDC')+'\nI documenti già caricati restano conservati.'))return;if(!admin()||actor!==getSession()?.user.id||n!==adminGeneration)return;saving=true;weekly.disabled=final.disabled=true;result.textContent='Salvataggio…';try{const r=await client().rpc('set_presence_upload_window',{p_month:month,p_site:site||null,p_final_only:finalOnly,p_expected_versions:versions});if(r.error)throw r.error;if(!admin()||actor!==getSession()?.user.id)return;result.textContent='Modalità salvata: '+(finalOnly?'solo mensile definitivo.':'solo settimanale.');}catch(e){if(admin()&&actor===getSession()?.user.id)result.textContent='Modalità non salvata: '+e.message;}finally{saving=false;await refreshAdmin();}}

 async function refreshWorker(){
  const n=++workerGeneration,weeklyCard=$('presenceWeeklyCard'),finalCard=$('presenceFinalCard');
  weeklyCard.hidden=finalCard.hidden=true;
  for(const id of ['updateSheet','replaceSheet','finalSheet','replaceFinalSheet'])$(id).disabled=true;
  if(!worker()){hint.textContent='';return;}
  const actor=getSession().user.id,site=getProfile().site;
  hint.textContent='Controllo calendario caricamenti…';
  try{
   const w=await readPresenceUploadWindow(client(),site);
   if(n!==workerGeneration||!worker()||actor!==getSession()?.user.id)return;
   const choice=$('workerWeekChoice');choice.replaceChildren();
   if(w.mode==='weekly'){
    const d=new Date(w.week+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-4);const start=d.toLocaleDateString('it-IT',{timeZone:'UTC'});d.setUTCDate(d.getUTCDate()+6);
    const option=document.createElement('option');option.value=w.week;option.textContent=start+' – '+d.toLocaleDateString('it-IT',{timeZone:'UTC'});choice.append(option);choice.value=w.week;
   }
   $('workerWeek').value=w.mode==='weekly'?w.week:'';choice.disabled=w.mode!=='weekly';
   let exists=false;
   if(w.mode!=='closed'){
    let q=client().from('documents').select('id').eq('worker_id',actor).eq('category','presenze').eq('month',w.month);
    q=w.mode==='weekly'?q.eq('week_ending',w.week).in('stage',['weekly','replacement']):q.eq('stage','final');
    const uploaded=await q.limit(1);if(uploaded.error)throw uploaded.error;
    if(n!==workerGeneration||!worker()||actor!==getSession()?.user.id)return;exists=!!uploaded.data?.length;
   }
   const weeklyExists=w.mode==='weekly'&&exists,finalExists=w.mode==='final'&&exists;
   $('updateSheet').classList.toggle('weekly-upload-exists',weeklyExists);
   $('updateSheet').setAttribute('aria-disabled',String(weeklyExists||isUploading()||w.mode!=='weekly'));
   $('updateSheet').title=weeklyExists?'Foglio già caricato: usa Sostituisci foglio presenze settimanale.':'';
   $('updateSheet').disabled=isUploading()||w.mode!=='weekly'||weeklyExists;
   $('updateSheet').textContent=weeklyExists?'Settimanale già caricato':'＋ Carica foglio presenze settimanale';
   $('replaceSheet').disabled=isUploading()||w.mode!=='weekly'||!weeklyExists;
   $('finalSheet').classList.toggle('final-upload-exists',finalExists);
   $('finalSheet').disabled=isUploading()||w.mode!=='final'||finalExists;
   $('finalSheet').textContent=finalExists?'Definitivo già caricato · '+w.month:'Invia foglio definitivo'+(w.mode==='final'?' · '+w.month:'');
   $('replaceFinalSheet').hidden=!finalExists;$('replaceFinalSheet').disabled=isUploading()||!finalExists||!finalReplacementAllowed(w);
   const deadline=new Date((w.month||'2000-01')+'-01T12:00:00Z');deadline.setUTCMonth(deadline.getUTCMonth()+1);deadline.setUTCDate(0);
   $('finalReplacementHelp').textContent=finalExists?(finalReplacementAllowed(w)?'Puoi sostituire il definitivo fino al '+deadline.toLocaleDateString('it-IT',{timeZone:'UTC'})+' incluso. Il foglio precedente resta nello storico.':'Il termine per sostituire il definitivo è scaduto: era consentito fino all’ultimo giorno del mese di riferimento.'):'Se devi correggere il definitivo dopo l’invio, potrai sostituirlo entro l’ultimo giorno del mese di riferimento.';
   weeklyCard.hidden=w.mode!=='weekly';finalCard.hidden=w.mode!=='final';hint.textContent=w.message;
  }catch(e){if(n===workerGeneration&&worker())hint.textContent='Impossibile verificare il calendario. Riprova: '+e.message;}
 }
 announce.onclick=()=>{if(admin()&&!saving&&scopeMonth===$('adminMonth').value&&scopeSite===$('adminSite').value)onAnnounce({month:scopeMonth,site:scopeSite});};weekly.onclick=()=>setMode(false);final.onclick=()=>setMode(true);refresh.onclick=refreshAdmin;$('openPresenceDialog').addEventListener('click',refreshWorker);$('workerWeekChoice').addEventListener('change',refreshWorker);$('month').addEventListener('change',refreshWorker);
 const visible=()=>{if(document.visibilityState==='visible'){if(worker())refreshWorker();else if(admin())refreshAdmin();}};window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);setInterval(visible,60000);
 return {refreshAdmin,refreshWorker,clear(){adminGeneration++;workerGeneration++;panel.hidden=true;hint.textContent='';$('presenceWeeklyCard').hidden=$('presenceFinalCard').hidden=true;rows=[];result.textContent='';}};
}
