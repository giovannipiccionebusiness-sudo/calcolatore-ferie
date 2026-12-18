import {canReclassify,chooseDocumentSection} from './document-classification.js?v=162';
import {createDocumentEmail} from './document-email.js?v=166';
import {createPresenceOperations} from './presence-operations.js?v=176';
import {uploadReference,inspectUploadImage,uploadDuplicates,showUploadReceipt} from './upload-feedback.js?v=153';
import {createPresenceUploadMode,assertPresenceUploadMode,readPresenceUploadWindow} from './presence-upload-mode.js?v=172';
import {createPresenceReminders} from './presence-reminders.js?v=176';
import {isAuthorizationRequest,documentAction,documentStatus} from './document-workflow.js?v=147';
import {createQuickPresence} from './quick-presence.js?v=153';
import {createDriveOcrPilot} from './drive-ocr-ui.js?v=133';
import {showDocument} from './document-viewer.js?v=165';
import {downloadDocument} from './document-download.js?v=134';
import {createNotificationReport} from './notification-report.js?v=153';
import {createSupervisor} from './supervisor.js?v=161';
import {createWeekChanges} from './week-changes.js?v=105';
import {createDailyPresence} from './daily-presence.js?v=86';
import {createAdminShifts} from './admin-shifts.js?v=82';
import {createPresenceConsole} from './presence-ui.js?v=133';
import './app-version.js?v=176';
import {createColleagueUpload} from './colleague-upload.js?v=169';
import {createHourBudget} from './hour-budget-ui.js?v=133';
import {accountSiteLabel,createWorkplaceSelect} from './workplaces.js?v=61';
import {setupPasswordRecovery} from './password-recovery.js?v=59';
import {createLeaveCalculator} from './leave-ui.js?v=136';
import {createAccountMenu} from './account-menu.js?v=50';
import {createNotificationCenter} from './notification-center.js?v=163';
import {setupOpenedPushNotice} from './push-open-notice.js?v=107';
import {createAdminMessages} from './admin-messages.js?v=153';
import {createPushControls} from './push-notifications.js?v=111';
import {openDocumentCamera} from './live-camera.js?v=60';
import {refreshAdminMenu,revealAdminTask,resetAdminMenu,openAdminSection} from './admin-menu.js?v=156';
import {revealWorkerTarget,refreshWorkerMenu,resetWorkerMenu} from './worker-menu.js?v=167';
import {appConfirm,appNotice} from './app-dialog.js?v=37';
import {createMultiPageCapture} from './multipage.js?v=35';
import {createWorkerArchive} from './archive.js?v=164';
import {createAutoArchiveScanner} from './auto-scan.js?v=166';
import {saveUploadDraft,readUploadDraft,deleteUploadDraft} from './upload-draft.js?v=35';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.10';
import {SUPABASE_URL,SUPABASE_ANON_KEY} from './config.js';
const $=id=>document.getElementById(id);
const configured=SUPABASE_URL.startsWith('https://')&&SUPABASE_ANON_KEY.length>20;
let authClient=null,sb=null,profile=null,session=null,docs=[],people=[],missing=[];
const safe=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateLabel=s=>new Date(s).toLocaleString('it-IT');
const typeLabel={presenze:'Foglio presenze',ferie:'Ferie',rol:'ROL',legge104:'Legge 104',malattia:'Malattia',congedo_parentale:'Congedo parentale'};
const stageLabel={weekly:'Aggiornamento settimanale',replacement:'Sostituzione settimanale',final:'Definitivo mensile',request:'Modulo firmato'};
const statusLabel={pending:'In verifica',verified:'Documento verificato',rejected:'Documento respinto'};
const isoLocalDate=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthNow=()=>isoLocalDate(new Date()).slice(0,7);
$('month').value=monthNow();$('adminMonth').value=monthNow();
$('workerWeek').value=weeklyEnd(false);
$('workerWeekChoice').onchange=()=>{$('workerWeek').value=$('workerWeekChoice').value;};
function currentReminderFriday(now=new Date()){
 const [year,month,day]=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(now).split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,day,12));
 date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+2)%7);
 return date.toISOString().slice(0,10);
}
let saturdayWorker=false;
renderWorkerWeekChoices();
function weeklyEnd(saturday,now=new Date()){
 const [y,m,d]=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(now).split('-').map(Number);
 const day=new Date(Date.UTC(y,m-1,d,12));
 day.setUTCDate(day.getUTCDate()-(day.getUTCDay()-5+7)%7);
 return day.toISOString().slice(0,10);
}
async function loadWeeklyEnd(){
 const owner=session?.user?.id;
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
 const {data,error}=await sb.from('worker_shifts').select('schedule').eq('worker_id',owner).lte('valid_from',day).order('valid_from',{ascending:false}).limit(1).maybeSingle();
 if(error)throw error;
 if(session?.user?.id!==owner)return;
 saturdayWorker=profile?.weekly_contract_saturday??!!data?.schedule?.[5]?.length;
 $('workerWeek').value=weeklyEnd(saturdayWorker);
 renderWorkerWeekChoices();
}
function weeklyKey(date){return date||'';}

function msg(t){$('appMsg').textContent=t}
function err(e){
 const text=e?.message||String(e);
 if(e?.code==='over_email_send_rate_limit'||/email rate limit exceeded/i.test(text)){
  const message='Al momento non è possibile completare la richiesta perché sono arrivate molte richieste. Riprova più tardi. Evita di premere ripetutamente “Richiedi registrazione”.';
  msg(message);appNotice(message);
 }else if(e?.code==='email_not_confirmed'||/email not confirmed/i.test(text)){
  const message='Il tuo account non è ancora pronto per l’accesso. Contatta il responsabile per verificare la registrazione e l’abilitazione. Non è necessario inviare una nuova richiesta.';
  msg(message);appNotice(message,'Accesso non disponibile');
 }else msg(text);
}
function node(tag,text,cls){const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el}
function button(label,cb,outline=false){const b=node('button',label,'doc-button'+(outline?' outline':''));b.type='button';b.onclick=cb;return b}

let uploadProgressListener=null;
function fetchWithUploadProgress(input,init={}){
 const url=String(input?.url||input),method=String(init.method||input?.method||'GET').toUpperCase();
 if(!uploadProgressListener||method!=='POST'||!url.includes('/storage/v1/object/private-documents/'))return fetch(input,init);
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  xhr.open(method,url);xhr.timeout=120000;
  new Headers(init.headers||input?.headers||{}).forEach((value,name)=>xhr.setRequestHeader(name,value));
  const abort=()=>xhr.abort();
  if(init.signal?.aborted){reject(new DOMException('Caricamento annullato','AbortError'));return;}
  init.signal?.addEventListener('abort',abort,{once:true});
  const cleanup=()=>init.signal?.removeEventListener('abort',abort);
  xhr.upload.onprogress=event=>{if(event.lengthComputable)uploadProgressListener?.(Math.min(100,Math.round(event.loaded/event.total*100)));};
  xhr.onload=()=>{cleanup();resolve(new Response(xhr.responseText,{status:xhr.status,statusText:xhr.statusText,headers:xhr.getAllResponseHeaders().trim().split(/[\r\n]+/).filter(Boolean).map(line=>{const i=line.indexOf(':');return [line.slice(0,i),line.slice(i+1).trim()];})}));};
  xhr.onerror=()=>{cleanup();reject(new Error('Connessione interrotta. Puoi riprendere l’invio.'));};
  xhr.ontimeout=()=>{cleanup();reject(new Error('Invio troppo lento. Puoi riprendere l’invio.'));};
  xhr.onabort=()=>{cleanup();reject(new DOMException('Caricamento interrotto. Puoi riprendere l’invio.','AbortError'));};
  xhr.send(init.body??null);
 });
}
let uploadStatusPanel=null,uploadBar=null,uploadStatusText=null;
function showUploadProgress(text,percent=null,completed=false,failed=false){
 if(!uploadStatusPanel){
  uploadStatusPanel=node('section',null,'card');uploadStatusPanel.style.cssText='position:sticky;top:8px;z-index:20;padding:18px;border:2px solid #087c70;box-shadow:0 6px 24px #0002;background:#fff';
  uploadStatusPanel.setAttribute('role','status');uploadStatusPanel.setAttribute('aria-live','polite');
  uploadStatusText=node('strong');uploadBar=node('progress');uploadBar.max=100;
  uploadBar.style.cssText='display:block;width:100%;height:22px;margin-top:12px;accent-color:#087c70';
  uploadBar.setAttribute('aria-label','Avanzamento invio documento');
  uploadStatusPanel.append(uploadStatusText,uploadBar);$('workerArea').prepend(uploadStatusPanel);
 }
 uploadStatusText.textContent=text;
 uploadStatusPanel.style.borderColor=failed?'#b42318':completed?'#087c70':'#268b81';
 uploadBar.hidden=failed;
 if(percent===null)uploadBar.removeAttribute('value');else uploadBar.value=percent;
 uploadStatusPanel.setAttribute('aria-busy',String(!completed&&!failed));
}

function showLogged(on){if(on)queueMicrotask(()=>document.dispatchEvent(new Event('app-session-ready')));accountMenu.refresh(on);if(!on){document.getElementById('uploadReceipt')?.remove();presenceUploadMode.clear();presenceOperations.clear();documentEmail.clear();supervisor.clear();notificationReport.clear();resetAdminMenu();}queueMicrotask(()=>{if(!on){weekChanges.clear();dailyPresence.clear();adminShifts.clear();}supervisor.refresh();pushControls.refresh();adminMessages.refresh();notificationCenter.refresh();leaveCalculator.refresh();hourBudget.refresh();ocrPilot.refresh();presenceConsole.refresh();colleagueUpload.refresh();});if(!on)resetWorkerMenu();if(!on||profile?.role!=='admin'||!profile?.active){archive.clear();quickPresence.clear();automaticScans.clear();multiPage.clear();}$('authArea').classList.toggle('hidden',on);$('loggedArea').classList.toggle('hidden',!on);$('workerArea').classList.toggle('hidden',!on||!profile?.active||profile.role==='admin');$('adminArea').classList.toggle('hidden',!on||!profile?.active||profile.role!=='admin');}
const passwordRecovery=setupPasswordRecovery({getClient:()=>authClient,onComplete:async()=>{session=null;profile=null;await reloadAccount();},notice:appNotice});
async function boot(){if(!configured){$('setupAlert').textContent='Configurazione mancante: apri INSTALLAZIONE.md. I documenti NON vengono inviati.';showLogged(false);$('loginBtn').disabled=true;$('signupBtn').disabled=true;return}
 authClient=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
 sb=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{accessToken:async()=>session?.access_token??null,global:{fetch:async(input,init={})=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),String(input?.url||input).includes('/storage/v1/')?120000:20000);try{return await fetchWithUploadProgress(input,{...init,signal:controller.signal})}finally{clearTimeout(timer)}}}});$('setupAlert').classList.add('hidden');
 authClient.auth.onAuthStateChange((event,s)=>{session=s;passwordRecovery.onAuth(event,s);if(event==='SIGNED_OUT'){profile=null;showLogged(false);msg('Accesso terminato.')}});
 const {data,error}=await authClient.auth.getSession();if(error)throw error;session=data.session;await reloadAccount();
}
async function reloadAccount(){profile=null;saturdayWorker=false;if(session){const {data,error}=await sb.from('profiles').select('*').eq('id',session.user.id).single();if(error){err(error);showLogged(false);return}profile=data;if(profile.active&&profile.role==='worker')await loadWeeklyEnd().catch(err);$('accountName').textContent=profile.full_name||session.user.email;$('accountInfo').textContent=profile.active?(profile.role==='admin'?'Amministratore':accountSiteLabel(profile)):'In attesa di abilitazione';}showLogged(!!session);if(!session){msg('Accedi o richiedi la registrazione.');return}if(!profile.active){msg('Registrazione ricevuta. L’amministratore deve abilitare il tuo account.');return}msg('');if(profile.role==='admin')await refreshAdmin();else {await restoreUploadState();}}
$('loginBtn').onclick=async()=>{
 const b=$('loginBtn');if(!sb){msg('Connessione in preparazione. Riprova tra qualche secondo.');return}
 const email=$('email').value.trim(),password=$('password').value;
 if(!email||!password){msg('Inserisci email e password.');return}
 b.disabled=true;b.textContent='Accesso in corso…';msg('Verifica delle credenziali…');
 try{
  const {data,error}=await authClient.auth.signInWithPassword({email,password});
  if(error)throw error;
  if(!data.session)throw new Error('Sessione non ricevuta. Riprova ad accedere.');
  session=data.session;msg('Accesso riuscito. Caricamento del pannello…');
  await reloadAccount();$('password').value='';
  if(profile?.active)(profile.role==='admin'?$('adminArea'):$('workerArea')).scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){err(e)}finally{b.disabled=false;b.textContent='Accedi'}
};
$('signupBtn').onclick=async()=>{
 const b=$('signupBtn');if(b.disabled)return;
 const email=$('email').value.trim(),password=$('password').value;
 if(!email||password.length<8){msg('Inserisci email e password di almeno 8 caratteri.');return;}
 const full_name=prompt('Inserisci nome e cognome completi:');if(!full_name?.trim())return;
 b.disabled=true;b.textContent='Invio richiesta…';
 try{
  const {data,error}=await authClient.auth.signUp({email,password,options:{emailRedirectTo:'https://giovannipiccionebusiness-sudo.github.io/calcolatore-ferie/',data:{full_name:full_name.trim()}}});
  if(error){err(error);return;}
  const message='Richiesta di registrazione inviata correttamente. Attendi l’abilitazione da parte del responsabile. Dopo l’abilitazione potrai accedere con email e password.';
  if(data?.session){session=data.session;await reloadAccount();}
  msg(message);appNotice(message,'Richiesta inviata');
 }catch(e){err(e);}finally{b.disabled=false;b.textContent='Richiedi registrazione';}
};
function missingSession(error){return error?.name==='AuthSessionMissingError'||/auth session missing/i.test(error?.message||'');}
function finishLogout(message='Accesso terminato.'){
  session=null;profile=null;docs=[];people=[];missing=[];selectedUpload=null;
  clearCameraSelection();clearCameraRetry();pendingDraft=null;recoveryPanel?.remove();recoveryPanel=null;
  uploadStatusPanel?.remove();uploadStatusPanel=null;uploadBar=null;uploadStatusText=null;
  $('password').value='';$('accountName').textContent='';$('accountInfo').textContent='';
  document.getElementById('uploadReceipt')?.remove();
  for(const id of ['pendingDocs','reviewedDocs','pendingUsers','auditList','deliveryList','docList','myNotifications','adminMobileReviews','adminMobileAuthorizations'])$(id)?.replaceChildren();
  showLogged(false);msg(message);$('tabDocs').click();$('authArea').scrollIntoView({behavior:'smooth',block:'center'});

}
let signingOut=false;
$('logoutBtn').onclick=async()=>{
 if(signingOut)return;
 if(uploading){msg('Attendi la fine del caricamento prima di uscire.');return;}
 if(!authClient){msg('Connessione in preparazione. Riprova tra qualche secondo.');return;}
 signingOut=true;const b=$('logoutBtn');b.disabled=true;b.textContent='Uscita…';msg('Disconnessione in corso…');
 let timer;
 try{
  const worker=profile?.role==='worker'?session?.user?.id:null;
  // Draft storage must never prevent Auth from signing out (IndexedDB can be blocked).
  if(worker)deleteUploadDraft(worker).catch(()=>{});
  await pushControls.beforeLogout();
  const result=await Promise.race([authClient.auth.signOut({scope:'local'}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Disconnessione non completata. Controlla la connessione e riprova.')),10000);})]);
  if(result?.error&&!missingSession(result.error))throw result.error;
  finishLogout();
 }catch(e){err(e);}finally{clearTimeout(timer);signingOut=false;b.disabled=false;b.textContent='Esci';}
};
$('month').onchange=refreshWorker;

let selectedUpload=null,uploading=false;

const CAMERA_KEY='ferie-facili-camera-selection';
let pendingDraft=null,recoveryPanel=null;
function clearCameraSelection(){try{sessionStorage.removeItem(CAMERA_KEY);}catch{}}
function rememberCameraSelection(selection){try{sessionStorage.setItem(CAMERA_KEY,JSON.stringify({selection,saved_at:Date.now()}));}catch{}}
function readCameraSelection(worker){
 try{const stored=JSON.parse(sessionStorage.getItem(CAMERA_KEY)||'null');
  if(!stored||stored.selection?.worker_id!==worker||Date.now()-stored.saved_at>3600000)return null;
  return stored.selection;
 }catch{return null;}
}

let cameraRetryPanel=null,cameraReturnTimer=null;
function clearCameraRetry(){
 if(cameraReturnTimer!==null){clearTimeout(cameraReturnTimer);cameraReturnTimer=null;}
 cameraRetryPanel?.remove();cameraRetryPanel=null;
}
function showCameraRetry(selection){
 if(!selection||uploading||pendingDraft||!profile?.active||selection.worker_id!==session?.user?.id)return;
 clearCameraRetry();showDocuments();
 uploadStatusPanel?.remove();uploadStatusPanel=null;uploadBar=null;uploadStatusText=null;
 cameraRetryPanel=node('section',null,'card');
 cameraRetryPanel.style.cssText='border:2px solid #b54708;background:#fff8ed;padding:20px;position:sticky;top:8px;z-index:21';
 cameraRetryPanel.setAttribute('role','alert');
 cameraRetryPanel.append(node('h3','Caricamento non completato'),node('p','La foto non è arrivata all’app e non è stata inviata. Riprova. Se succede ancora, scatta la foto con la Fotocamera del telefono e poi selezionala dalla Galleria.'));
 cameraRetryPanel.append(button('Riprova caricamento',()=>pick(selection.stage)),button('Chiudi avviso',()=>{clearCameraRetry();clearCameraSelection();selectedUpload=null;},true));
 $('workerArea').prepend(cameraRetryPanel);
 cameraRetryPanel.scrollIntoView({behavior:'smooth',block:'start'});
}
function checkCameraReturn(){
 if(document.visibilityState==='hidden'||!session?.user?.id||uploading||pendingDraft)return;
 const saved=readCameraSelection(session.user.id);
 if(!saved)return;
 if(cameraReturnTimer!==null)clearTimeout(cameraReturnTimer);
 // Give the system picker time to dispatch its change event before declaring that no file arrived.
 cameraReturnTimer=setTimeout(()=>{
  cameraReturnTimer=null;
  if(!uploading&&!pendingDraft&&!$('docPicker').files?.length)showCameraRetry(saved);
 },2000);
}
window.addEventListener('focus',checkCameraReturn);
document.addEventListener('visibilitychange',checkCameraReturn);
$('docPicker').addEventListener('cancel',checkCameraReturn);

function showDocuments(){
 $('docsApp').classList.remove('hidden');$('calcApp').classList.add('hidden');
 $('tabDocs').classList.add('active');$('tabCalc').classList.remove('active');
}
function renderUploadRecovery(){
 recoveryPanel?.remove();recoveryPanel=null;
 if(!pendingDraft||profile?.id!==pendingDraft.worker_id)return;
 recoveryPanel=node('section',null,'card');
 recoveryPanel.append(node('h3','Foto pronta da inviare'),node('p',uploadReference(pendingDraft.payload,profile.full_name)),node('p','La foto selezionata è conservata temporaneamente su questo dispositivo. Puoi riprendere l’invio senza scattarla di nuovo.'));
 recoveryPanel.append(button('Riprendi invio',()=>sendUploadDraft(pendingDraft)),button('Elimina bozza',async()=>{
  if(uploading)return;
  await deleteUploadDraft(session.user.id).catch(()=>{});pendingDraft=null;renderUploadRecovery();msg('Bozza eliminata.');
 },true));
 $('workerArea').prepend(recoveryPanel);
}
async function restoreUploadState(){
 if(profile?.role!=='worker'||!profile.active)return;
 const saved=readCameraSelection(session.user.id);
 pendingDraft=await readUploadDraft(session.user.id).catch(()=>null);
 if(saved){
  $('month').value=saved.month;$('workerWeek').value=saved.week||'';
  renderWorkerWeekChoices();
  if(saved.stage==='request'){$('docType').value=saved.category;$('docNote').value=saved.note||'';}
 }
 if(pendingDraft)$('month').value=pendingDraft.payload.month;
 await refreshWorker();
 if(saved&&!pendingDraft){
  try{selectedUpload=await validateUploadSelection(saved.stage);}catch{selectedUpload=null;}
  showCameraRetry(saved);
 }
 if(pendingDraft){showDocuments();renderUploadRecovery();}else await multiPage.restore(session.user.id);
}
const uploadButtons=['updateSheet','replaceSheet','finalSheet','uploadOther'];
async function validateUploadSelection(a){
 if(!profile?.active||profile.role!=='worker')throw new Error('Accedi con un account lavoratore abilitato.');
 const weekly=['weekly','replacement'].includes(a),date=$('workerWeek').value,week=weekly?weeklyKey(date):null;
 const month=weekly?(week?.slice(0,7)||''):a==='final'?(await readPresenceUploadWindow(sb,profile.site)).month:$('month').value;
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Seleziona la fine della settimana o il mese di riferimento.');
 if(weekly&&(!week||!/^\d{4}-\d{2}-\d{2}$/.test(week)||new Date(week+'T12:00:00').getDay()!==5)){
  $('workerWeekChoice').focus();throw new Error('Seleziona la fine della settimana prevista dal tuo orario.');
 }
 let matching=docs;
 if(a==='replacement'||a==='weekly'){
  const {data,error}=await sb.from('documents').select('id,category,stage,week_ending,created_at,replaces').eq('worker_id',session.user.id).eq('month',month);
  if(error)throw error;
  matching=data||[];
 }
 const replacedIds=new Set(matching.map(d=>d.replaces).filter(Boolean));
 const recent=matching.filter(d=>!replacedIds.has(d.id)&&d.category==='presenze'&&['weekly','replacement'].includes(d.stage)&&d.week_ending===week).sort((a,b)=>b.created_at.localeCompare(a.created_at));
 if(a==='weekly'&&recent.length)throw new Error('Hai già caricato il foglio presenze per questa settimana. Per correggerlo premi “Sostituisci foglio presenze settimanale”.');
 if(a==='replacement'&&!recent.length)throw new Error('Non risulta un foglio già inviato per la settimana selezionata. Chiudi questo avviso, apri “Carica foglio presenze” e premi “Carica foglio presenze settimanale” per il primo invio.');
 await assertPresenceUploadMode(sb,{site:profile.site,month,stage:a,week,category:a==='request'?$('docType').value:'presenze'});
 return Object.freeze({stage:a,month,week,category:a==='request'?$('docType').value:'presenze',replaces:a==='replacement'?recent[0].id:null,note:a==='request'?$('docNote').value.trim():'',worker_id:session.user.id,site:profile.site});
}
async function pick(a){
 if(uploading)return;
 if(a==='weekly'&&$('updateSheet').classList.contains('weekly-upload-exists')){appNotice('Hai già caricato il foglio presenze per questa settimana. Per correggerlo premi “Sostituisci foglio presenze settimanale”.','Foglio già caricato');return;}
 if(pendingDraft){showDocuments();renderUploadRecovery();appNotice('Hai già una foto pronta da inviare. Riprendi o elimina il caricamento in sospeso prima di scegliere un altro foglio.','Caricamento in sospeso');return;}
 try{
  const selected=await validateUploadSelection(a);revealWorkerTarget(a==='request'?$('docType'):$('updateSheet'));
  if(a==='final'&&selected.month>=monthNow()&&!await appConfirm('Il mese selezionato è ancora in corso. Il foglio definitivo deve comprendere tutti i giorni del mese. Continuare?'))return;
  if(a==='final'&&!await appConfirm('Confermi che il foglio è completo per TUTTO il mese e firmato a mano?'))return;
  if(selected.category==='congedo_parentale'){clearCameraRetry();clearCameraSelection();showDocuments();multiPage.open(selected).catch(err);return;}
  clearCameraRetry();clearCameraSelection();showDocuments();
  const captured=await openDocumentCamera();
  if(!captured)return;
  if(captured==='gallery'){selectedUpload=selected;rememberCameraSelection(selected);$('docPicker').value='';$('docPicker').click();}
  else await acceptUploadFile(captured,selected);
 }catch(e){err(e);appNotice(e.message||'Riprova dopo aver aggiornato l’elenco.',a==='replacement'?'Sostituzione del foglio':'Caricamento non avviato');}
}
$('updateSheet').onclick=()=>pick('weekly');$('replaceSheet').onclick=()=>pick('replacement');$('finalSheet').onclick=()=>pick('final');$('uploadOther').onclick=()=>pick('request');
$('docType').addEventListener('change',()=>{
 multiPage.close();
});
function weekEnding(){const d=new Date(),f=new Date(d);f.setDate(d.getDate()+((5-d.getDay()+7)%7));return isoLocalDate(f);}

$('docPicker').onchange=async()=>{
 const file=$('docPicker').files?.[0];if(!file){checkCameraReturn();return;}
 clearCameraRetry();await appReady;const selected=selectedUpload;if(!selected||uploading)return;
 try{await acceptUploadFile(file,selected);}catch(e){err(e);}
};
async function acceptUploadFile(file,selected){
 const allowed=['image/jpeg','image/png','image/webp','application/pdf'];
 if(!allowed.includes(file.type)||file.size>12*1024*1024)throw new Error('Sono accettati JPEG, PNG, WebP e PDF fino a 12 MB.');
 if(session?.user?.id!==selected.worker_id||!profile?.active)throw new Error('Account cambiato: seleziona nuovamente il documento.');
 const id=crypto.randomUUID(),ext=file.type==='application/pdf'?'pdf':file.type.split('/')[1],path=selected.worker_id+'/'+selected.month+'/'+id+'.'+ext;
 const payload={id,worker_id:selected.worker_id,site:selected.site,month:selected.month,category:selected.category,stage:selected.stage,week_ending:selected.week,replaces:selected.replaces,file_path:path,file_name:file.name,note:selected.note,authorization:['ferie','rol'].includes(selected.category)?'pending':'not_applicable'};
 pendingDraft={worker_id:selected.worker_id,id,path,payload,file};
 selectedUpload=null;
 // Persist the actual photo before any network transfer. If storage is unavailable, still allow sending.
 showUploadProgress('Preparazione della foto…');
 await saveUploadDraft(pendingDraft).catch(()=>{});
 clearCameraSelection();
 await sendUploadDraft(pendingDraft);
}

async function sendUploadDraft(draft){
 if(!draft||uploading||session?.user?.id!==draft.worker_id||!profile?.active)return;
 let completedWeek=null; uploading=true;uploadButtons.forEach(id=>$(id).disabled=true);
 try{
  showDocuments();showUploadProgress('Preparazione invio…');uploadStatusPanel.scrollIntoView({behavior:'smooth',block:'start'});msg('Caricamento in corso… Attendi la conferma prima di chiudere.');
  // A response may have been lost after the INSERT succeeded. Reuse the saved UUID, never duplicate it.
  const existing=await sb.from('documents').select('id').eq('id',draft.id).maybeSingle();
  if(existing.error)throw existing.error;
  if(!existing.data){
   await assertPresenceUploadMode(sb,draft.payload);
   const candidates=await sb.from('documents').select('id,stage,category,week_ending,review_status,file_name').eq('worker_id',draft.worker_id).eq('month',draft.payload.month);if(candidates.error)throw candidates.error;
   const duplicates=uploadDuplicates(candidates.data||[],draft.payload),warnings=await inspectUploadImage(draft.file),signature=duplicates.map(d=>d.id).sort().join(',')+'|'+warnings.join('|');
   if(draft.preflightSignature!==signature){const message=uploadReference(draft.payload,profile.full_name)+(duplicates.length?'\nEsiste già un documento per questo periodo: stai inviando un ulteriore caricamento.':'')+(warnings.length?'\n'+warnings.join('\n'):'')+'\nConfermi il documento e il periodo?';if(!await appConfirm(message)){showUploadProgress('Foto conservata: riprendi l’invio oppure elimina la bozza.',null,false,true);renderUploadRecovery();return;}draft.preflightSignature=signature;await saveUploadDraft(draft).catch(()=>{});}
   if(session?.user?.id!==draft.worker_id||!profile?.active)throw Error('Account cambiato.');
   showUploadProgress('Invio foto · 0%',0);
   uploadProgressListener=percent=>showUploadProgress('Invio foto · '+percent+'%',percent);
   let uploadedToR2=false;
   try{
    const actor=draft.worker_id;
    const assertActor=()=>{if(session?.user?.id!==actor||!profile?.active)throw Error('Account cambiato.');};
    const callR2=async(body)=>{assertActor();const r=await sb.functions.invoke('r2-document-upload',{body,headers:{Authorization:'Bearer '+session.access_token}});assertActor();if(r.error||!r.data)throw Error('R2 non disponibile');return r.data;};
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await draft.file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    const prepared=await callR2({action:'prepare',document_id:draft.id,month:draft.payload.month,mime_type:draft.file.type,byte_size:draft.file.size,sha256});
    if(!prepared.verified){
     const url=new URL(prepared.url);
     if(url.protocol!=='https:'||url.hostname!=='1fb19548b8be9f486f518ba5e9bf79f3.eu.r2.cloudflarestorage.com'||url.port||url.username||url.password||!url.pathname.startsWith('/lavoro-facile-documenti/_pending/'+actor+'/'))throw Error('Indirizzo caricamento non valido');
     assertActor();
     await new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();xhr.open('PUT',url.href);xhr.timeout=120000;xhr.setRequestHeader('Content-Type',draft.file.type);
      xhr.upload.onprogress=e=>{if(e.lengthComputable)uploadProgressListener?.(Math.min(95,Math.round(e.loaded/e.total*95)));};
      xhr.onload=()=>xhr.status>=200&&xhr.status<300?resolve():reject(Error('Invio R2 non riuscito'));
      xhr.onerror=xhr.ontimeout=xhr.onabort=()=>reject(Error('Connessione R2 interrotta'));
      xhr.send(draft.file);
     });
     showUploadProgress('Verifica integrità del documento…',95);
     const verified=await callR2({action:'verify',document_id:draft.id});
     if(!verified.verified)throw Error('Verifica R2 non riuscita');
    }
    assertActor();uploadedToR2=true;
   }catch{
    // Keep the original route available if R2 fails. Reuse the same document UUID and bytes.
    if(session?.user?.id!==draft.worker_id||!profile?.active)throw Error('Account cambiato.');
    showUploadProgress('Connessione alternativa · invio foto…',0);
   }
   if(!uploadedToR2){
    const {error:uploadError}=await sb.storage.from('private-documents').upload(draft.path,draft.file,{contentType:draft.file.type,upsert:false});
    if(uploadError&&String(uploadError.statusCode)!=='409'&&!/already exists|duplicate/i.test(uploadError.message||''))throw uploadError;
   }
   uploadProgressListener=null;
   showUploadProgress('Foto inviata. Salvataggio del documento…');
   const {error}=await sb.from('documents').insert(draft.payload);
   if(error){
    if(error.code==='23505'){
     const check=await sb.from('documents').select('id').eq('id',draft.id).maybeSingle();
     if(check.error||!check.data)throw error;
    }else throw error;
   }
  }
  await deleteUploadDraft(draft.worker_id).catch(()=>{});
  pendingDraft=null;clearCameraSelection();renderUploadRecovery();
  showUploadProgress('✓ Documento caricato correttamente · 100%',100,true);
  if(draft.payload.stage==='request')document.getElementById('workerDocumentDialog')?.close();msg('Documento inviato correttamente.');showUploadReceipt({mount:$('workerArea'),payload:draft.payload,name:profile.full_name,onOpen:()=>openFile(draft.payload)});await refreshWorker().catch(e=>msg('Documento inviato. Elenco non aggiornato: '+e.message));if(weekChanges.canOpen(draft.payload))completedWeek=draft.payload;
 }catch(e){
  showUploadProgress('Invio non completato. Premi Riprendi invio.',null,false,true);renderUploadRecovery();err(e);$('appMsg').scrollIntoView({behavior:'smooth',block:'center'});
 }finally{uploadProgressListener=null;uploading=false;uploadButtons.forEach(id=>$(id).disabled=false);await presenceUploadMode.refreshWorker();}
 if(completedWeek)weekChanges.open(completedWeek).catch(e=>msg('Foglio caricato. Variazioni non ancora inserite: '+e.message));
}
async function previewArchiveOriginal(d){return openFile(d);}
async function openFile(d){
 const owner=session?.user?.id;
 const popup=await showDocument(()=>downloadDocument(sb,d,session?.access_token),{name:d.file_name||'Documento',context:['Sezione: '+(typeLabel[d.category]||d.category||'Documenti'),people.find(p=>p.id===d.worker_id)?.full_name||d.recipient_name||(d.worker_id===session?.user?.id?profile?.full_name:''),stageLabel[d.stage],d.month].filter(Boolean).join(' · '),onReconnect:adminAllowed()?()=>reconnectDrive():null,allowed:()=>session?.user?.id===owner&&!!profile?.active});
 if(popup?.open&&adminAllowed())popup.querySelector('nav').append(button('Elimina caricamento',async()=>{if(await deleteDocument(d))popup.close();},true));
 if(popup?.open&&adminAllowed()&&canReclassify(d))popup.querySelector('nav').append(button('Cambia sezione',async()=>{if(await reclassifyDocument(d))popup.close();},true));
 if(popup?.open&&adminAllowed()&&d.worker_id==='60d6c259-e421-474b-9c5c-cc1d641e32d5'&&d.category==='presenze')popup.querySelector('nav').append(button('Confronta ore · prova OCR',()=>{popup.close();ocrPilot.openDocument(d);},true));
 return popup;
}
async function refreshWorker(){if(!profile?.active||profile.role==='admin')return;const {data,error}=await sb.from('documents').select('*').eq('worker_id',session.user.id).eq('month',$('month').value).order('created_at',{ascending:false});if(error){err(error);return}docs=data||[];const area=$('docList');area.replaceChildren();if(!docs.length)area.textContent='Nessun documento per questo mese.';
 for(const d of docs){const row=node('div',null,'doc-row'),left=node('div');left.append(node('strong',`${typeLabel[d.category]} · ${stageLabel[d.stage]}`),node('small',`${dateLabel(d.created_at)} · ${documentStatus(d)}`));if(d.submitted_name)left.append(node('small','Inviato da '+d.submitted_name+' per '+(d.recipient_name||profile?.full_name||'il collega')));if(d.review_reason)left.append(node('small','Motivo: '+d.review_reason));if(d.authorization==='approved')left.append(node('small','Richiesta autorizzata'));if(d.authorization==='denied')left.append(node('small','Richiesta non autorizzata'));row.append(left,button('Apri',()=>openFile(d),true));if(weekChanges.canOpen(d)&&!docs.some(x=>x.replaces===d.id))left.append(button('Supplementare e assenze',()=>weekChanges.open(d).catch(err),true));area.append(row)}
 const weeks=docs.filter(d=>['weekly','replacement'].includes(d.stage));const finals=docs.filter(d=>d.stage==='final');$('weeklySummary').textContent=`${weeks.length} caricamenti settimanali · ${finals.length? 'Foglio definitivo: '+statusLabel[finals[0].review_status]:'Foglio definitivo non ancora verificato'}`;
 const {data:notes}=await sb.from('notifications').select('*').eq('worker_id',session.user.id).order('created_at',{ascending:false}).limit(30);const n=$('myNotifications');n.replaceChildren();if(!notes?.length)n.textContent='Nessun messaggio.';for(const t of notes||[]){const row=node('div',null,'doc-row'),left=node('div');left.append(node('strong',t.message),node('small',dateLabel(t.created_at)));row.append(left);if(!t.read_at)row.append(button('Letto',async()=>{await sb.rpc('mark_notification_read',{p_id:t.id});await refreshWorker()},true));n.append(row)}refreshWorkerMenu(docs,notes||[]);}
$('adminSite').onchange=()=>refreshAdmin();$('adminMonth').onchange=()=>refreshAdmin();$('refreshAdmin').onclick=()=>refreshAdmin();
async function refreshAdmin(){if(profile?.role!=='admin')return;const [p,d]=await Promise.all([sb.from('profiles').select('*').order('full_name'),sb.from('documents').select('*').eq('month',$('adminMonth').value).order('created_at',{ascending:false})]);if(p.error||d.error){err(p.error||d.error);return}const emailActor=session?.user.id;const emailResult=await sb.rpc('admin_worker_emails');if(profile?.role!=='admin'||session?.user.id!==emailActor)return;const emailMap=new Map((emailResult.data||[]).map(x=>[x.id,x.email]));people=(p.data||[]).map(x=>({...x,login_email:emailMap.get(x.id)||null}));docs=(d.data||[]).filter(x=>!$('adminSite').value||x.site===$('adminSite').value);const active=people.filter(x=>x.active&&x.role==='worker'&&(!$('adminSite').value||x.site===$('adminSite').value));$('adminStats').textContent=`${active.length} lavoratori attivi · ${docs.length} caricamenti nel mese · ${docs.filter(x=>documentAction(x)==='review').length} da verificare · ${docs.filter(x=>documentAction(x)==='authorize').length} da autorizzare`;
 const pend=$('pendingDocs'),done=$('reviewedDocs');pend.replaceChildren();done.replaceChildren();for(const d of docs.filter(d=>!docs.some(x=>x.replaces===d.id))){const person=people.find(x=>x.id===d.worker_id),target=documentAction(d)==='review'?pend:done,row=node('div',null,'doc-row'),left=node('div');left.append(node('strong',`${person?.full_name||d.recipient_name||'Lavoratore'} · ${typeLabel[d.category]}`),node('small',`${stageLabel[d.stage]} · ${dateLabel(d.created_at)} · ${documentStatus(d)}`));if(d.submitted_name)left.append(node('small','Inviato da '+d.submitted_name+' per '+(d.recipient_name||person?.full_name||'il collega')));if(d.review_reason)left.append(node('small',d.review_reason));row.append(left);const controls=node('div',null,'doc-toolbar');controls.append(button('Apri',()=>openFile(d),true));if(documentAction(d)==='review'){controls.append(button('Verifica',()=>review(d,'verified')),button('Respingi',()=>review(d,'rejected'),true))}else if(documentAction(d)==='authorize'){controls.append(button('Autorizzare',()=>authorize(d,'approved')),button('Non autorizzare',()=>authorize(d,'denied'),true))}if(canReclassify(d))controls.append(button('Cambia sezione',()=>reclassifyDocument(d),true));controls.append(button('Elimina caricamento',()=>deleteDocument(d),true));row.dataset.documentId=d.id;row.dataset.adminAction=documentAction(d);row.append(controls);target.append(row)}if(!pend.childNodes.length)pend.textContent='Nessun documento da verificare.';if(!done.childNodes.length)done.textContent='Nessun documento verificato o respinto.';
 const users=$('pendingUsers');users.replaceChildren();for(const p of people.filter(x=>!x.active&&x.role==='worker')){const row=node('div',null,'doc-row'),left=node('div');left.append(node('strong',p.full_name||p.id),node('small',p.id));const select=node('select');select.className='doc-select';for(const [v,label] of [['N153','Corte d’Appello'],['N148','ENAV'],['N154','N154 - Acquedotto Pugliese']]){const opt=node('option',label);opt.value=v;select.append(opt)}const ctl=node('div');ctl.append(select,button('Abilita',async()=>{if(!confirm('Abilitare questo lavoratore per '+select.value+'?'))return;const {error}=await sb.from('profiles').update({active:true,site:select.value}).eq('id',p.id);if(error)err(error);else refreshAdmin()}));row.append(left,ctl);users.append(row)}if(!users.childNodes.length)users.textContent='Nessuna richiesta di registrazione in sospeso.'}
async function addNotification(worker_id,kind,message,week_ending=null){return sb.from('notifications').insert({worker_id,kind,message,week_ending,created_by:session.user.id})}

function documentMessage(d,event,status,reason=''){
 const viewed={
  presenze:'Il foglio presenze è stato visionato dal responsabile.',
  ferie:'La richiesta di ferie è stata visionata dal responsabile. È in attesa di autorizzazione.',
  rol:'La richiesta di permessi ROL è stata visionata dal responsabile. È in attesa di autorizzazione.',
  legge104:'La comunicazione dei giorni di legge 104 è stata visionata dal responsabile.',
  malattia:'La comunicazione dei giorni di malattia è stata visionata dal responsabile.',
  congedo_parentale:'La richiesta di congedo parentale è stata visionata dal responsabile.'
 };
 const names={presenze:'Il foglio presenze',ferie:'La richiesta di ferie',rol:'La richiesta di permessi ROL',legge104:'La comunicazione dei giorni di legge 104',malattia:'La comunicazione dei giorni di malattia',congedo_parentale:'La richiesta di congedo parentale'};
 let text;
 if(event==='authorization'){
  const name=d.category==='ferie'?'Le ferie richieste':'I permessi ROL richiesti';
  text=status==='approved'?name+' sono stati autorizzati dal responsabile.':name+' non sono stati autorizzati dal responsabile.';
  if(reason)text+=' Motivo: '+reason;

 }else text=status==='verified'?(viewed[d.category]||'Il documento è stato visionato dal responsabile.'):(names[d.category]||'Il documento')+' — documento respinto dal responsabile. Motivo: '+reason;
 const month=/^\d{4}-\d{2}$/.test(d.month||'')?d.month.slice(5,7)+'/'+d.month.slice(0,4):'';
 const week=/^\d{4}-\d{2}-\d{2}$/.test(d.week_ending||'')?d.week_ending.slice(8,10)+'/'+d.week_ending.slice(5,7)+'/'+d.week_ending.slice(0,4):'';
 return text+(month?' Mese di riferimento: '+month+'.':'')+(week?' Settimana con venerdì '+week+'.':'');
}

const deletingDocuments=new Set();
async function deleteDocument(d){
 if(!adminAllowed()||deletingDocuments.has(d.id))return false;
 deletingDocuments.add(d.id);let saved=false;
 try{
  const actor=session.user.id;
  const name=people.find(p=>p.id===d.worker_id)?.full_name||d.recipient_name||'Lavoratore';
  if(!await appConfirm('Eliminare questo caricamento?\n'+name+' · '+(typeLabel[d.category]||d.category)+' · '+(stageLabel[d.stage]||d.stage)+'\n'+(d.file_name||'Documento')+' · '+d.month+(d.week_ending?' · Settimana: '+d.week_ending:'')+'\nCaricato il '+dateLabel(d.created_at)+'\nScomparirà dagli elenchi e dagli avvisi da gestire. Il file originale sarà conservato per sicurezza.'))return false;
  if(!adminAllowed()||session.user.id!==actor)return false;
  const {data,error}=await sb.rpc('delete_duplicate_document',{p_document:d.id,p_expected_version:d.classification_version??1,p_expected_review:d.review_status,p_expected_authorization:d.authorization});
  if(error)throw error;if(data!==d.id)throw Error('Eliminazione non confermata. Aggiorna l’elenco.');
  saved=true;await refreshAdmin();msg('Caricamento eliminato.');return true;
 }catch(e){appNotice(saved?'Il caricamento è stato eliminato. Aggiorna l’elenco per visualizzare il risultato.':(e.message||'Riprova dopo aver aggiornato l’elenco.'),saved?'Caricamento eliminato':'Eliminazione non eseguita');return saved;}
 finally{deletingDocuments.delete(d.id);}
}

async function reclassifyDocument(d){
 const changed=await chooseDocumentSection(d,{allowed:adminAllowed,save:async(document,category,metadata)=>{
  const {data,error}=await sb.rpc('reclassify_document_full',{p_document:document.id,p_category:category,p_stage:metadata.stage,p_week_ending:metadata.week_ending,p_expected_version:document.classification_version??1,p_expected_review:document.review_status,p_expected_authorization:document.authorization});
  if(error)throw error;if(!data||data.category!==category)throw Error('Spostamento non salvato. Aggiorna e riprova.');
 }});
 if(changed){await refreshAdmin();await notificationCenter.refresh(true);msg('Documento spostato nella sezione corretta, in attesa di gestione.');}
 return changed;
}

const reviewing=new Set();
async function review(d,status){
 if(reviewing.has(d.id))return false;
 let reason=null;const label=`${typeLabel[d.category]} · ${stageLabel[d.stage]} · ${dateLabel(d.created_at)}`;
 if(status==='rejected'){reason=prompt('Motivo del rifiuto per '+label+' (obbligatorio):');if(!reason?.trim())return false}
 else if(!confirm('Verificare questo documento?\n'+label))return false;
 reviewing.add(d.id);msg('Salvataggio verifica…');let saved=false;
 try{
  const {data,error}=await sb.from('documents').update({review_status:status,review_reason:reason,reviewed_by:session.user.id,reviewed_at:new Date().toISOString()}).eq('id',d.id).eq('category',d.category).eq('classification_version',d.classification_version??1).eq('review_status',d.review_status).select('id,review_status,reviewed_at').single();
  if(error)throw error;if(data?.id!==d.id||data.review_status!==status)throw Error('Verifica non salvata. Aggiorna e riprova.');saved=true;
  const r=d.worker_id&&!d.submitted_name?await addNotification(d.worker_id,'review',documentMessage(d,'review',status,reason)):{error:null};
  await refreshAdmin();msg((status==='verified'?'Documento verificato: ':'Documento respinto: ')+label+(r.error?' · Messaggio al lavoratore non inviato.':''));return true;
 }catch(e){err(e);appNotice(saved?'La verifica è stata salvata. Aggiorna l’elenco per visualizzare lo stato aggiornato.':(e.message||'Riprova dopo aver aggiornato l’elenco.'),saved?'Verifica salvata':'Verifica non salvata');return saved;}finally{reviewing.delete(d.id)}
}
const authorizing=new Set();
async function authorize(d,status){
 if(authorizing.has(d.id)||!isAuthorizationRequest(d)||!['approved','denied'].includes(status))return;
 if(!confirm(status==='approved'?'Autorizzare la richiesta?':'Non autorizzare la richiesta?'))return;
 let reason=null;if(status==='denied'){reason=prompt('Motivo della mancata autorizzazione (obbligatorio):');if(!reason?.trim())return;reason=reason.trim();if(reason.length>250){msg('La motivazione può contenere al massimo 250 caratteri.');return;}}
 authorizing.add(d.id);msg('Salvataggio autorizzazione…');
 try{
  const changes={review_status:'verified',authorization:status,authorized_at:new Date().toISOString()};if(reason)changes.review_reason=reason;
  const {data,error}=await sb.from('documents').update(changes).eq('id',d.id).eq('category',d.category).eq('classification_version',d.classification_version??1).eq('authorization','pending').in('review_status',['pending','verified']).select('id,authorization').single();
  if(error)throw error;if(data?.id!==d.id||data.authorization!==status)throw Error('Autorizzazione non salvata. Aggiorna e riprova.');
  const r=d.worker_id&&!d.submitted_name?await addNotification(d.worker_id,'authorization',documentMessage(d,'authorization',status,reason)):{error:null};
  await refreshAdmin();await notificationCenter.refresh(true);msg((status==='approved'?'Richiesta autorizzata.':'Richiesta non autorizzata.')+(r.error?' · Messaggio al lavoratore non inviato.':''));
 }catch(e){err(e)}finally{authorizing.delete(d.id)}
}

function renderWorkerWeekChoices(){const end=weeklyEnd(false);$('workerWeekChoice').replaceChildren(new Option(reminderWeekRange(end),end));$('workerWeekChoice').value=end;$('workerWeek').value=end;}

function reminderWeekRange(value){
 if(!value)return '';
 const end=new Date(value+'T12:00:00Z');
 if(end.getUTCDay()!==5)return '';
 const start=new Date(end);
 start.setUTCDate(start.getUTCDate()-4);
 end.setUTCDate(end.getUTCDate()+2);
 const format=(date,options)=>new Intl.DateTimeFormat('it-IT',{timeZone:'UTC',...options}).format(date);
 const sameYear=start.getUTCFullYear()===end.getUTCFullYear();
 const first=sameYear&&start.getUTCMonth()===end.getUTCMonth()?start.getUTCDate():format(start,{day:'numeric',month:'long',...(!sameYear?{year:'numeric'}:{})});
 return 'dal '+first+' al '+format(end,{day:'numeric',month:'long',year:'numeric'});
}
const reminderFriday=new Date(currentReminderFriday()+'T12:00:00Z');
for(let i=0;i<104;i++){
 const value=reminderFriday.toISOString().slice(0,10);
 $('weekDate').add(new Option(reminderWeekRange(value),value));
 reminderFriday.setUTCDate(reminderFriday.getUTCDate()-7);
}
$('weekDate').addEventListener('change',()=>{
 $('missingList').replaceChildren();
 $('whatsappReminderLinks').replaceChildren();
});
$('findMissing').onclick=async()=>{const week=$('weekDate').value,site=$('adminSite').value;if(!week){msg('Seleziona una settimana.');return}if(new Date(week+'T12:00:00').getDay()!==5){msg('Seleziona una settimana valida.');return}const first=new Date(week+'T12:00:00');first.setDate(first.getDate()-6);const start=isoLocalDate(first);const {data,error}=await sb.from('documents').select('worker_id,week_ending,created_at,stage,review_status').in('stage',['weekly','replacement']).eq('week_ending',week);if(week!==$('weekDate').value)return;if(error){err(error);return}const delivered=new Set((data||[]).filter(x=>x.review_status!=='rejected').map(x=>x.worker_id));missing=people.filter(p=>p.active&&p.role==='worker'&&p.site&&(!site||p.site===site)&&!delivered.has(p.id));const area=$('missingList');area.replaceChildren();if(!missing.length){area.textContent='Tutti hanno consegnato per la settimana selezionata.';return}for(const p of missing){const row=node('label',null,'doc-row'),cb=document.createElement('input');cb.type='checkbox';cb.checked=true;cb.style.width='auto';cb.dataset.uid=p.id;row.append(cb,node('span',`${p.full_name} · ${p.site}`));area.append(row)}msg(`${missing.length} lavoratori senza consegna per la settimana selezionata.`)};
function selectedMissing(){return missing.filter(p=>document.querySelector(`#missingList input[data-uid="${p.id}"]`)?.checked)}
$('sendReminders').onclick=async()=>{const sel=selectedMissing(),week=$('weekDate').value;if(!sel.length){msg('Nessun lavoratore selezionato.');return}if(!confirm(`Inviare ${sel.length} solleciti nell'app?`))return;let sent=0,duplicates=0;for(const p of sel){const r=await addNotification(p.id,'reminder',`Non risulta consegnato il foglio presenze della settimana ${reminderWeekRange(week)}. Carica il foglio cartaceo compilato e firmato.`,week);if(r.error){if(r.error.code==='23505')duplicates++;else err(r.error)}else sent++}msg(`${sent} notifiche nell'app registrate; ${duplicates} solleciti già presenti.`)};
$('whatsappReminders').onclick=()=>{
 const selected=selectedMissing();
 if(!selected.length){msg('Nessun lavoratore selezionato.');return;}
 const links=$('whatsappReminderLinks');
 links.replaceChildren();
 const week=reminderWeekRange($('weekDate').value);
 for(const person of selected){
  let phone=String(person.phone||'').replace(/\D/g,'').replace(/^00/,'');
  if(/^3\d{8,9}$/.test(phone))phone='39'+phone;
  if(!/^[1-9]\d{7,14}$/.test(phone)){links.append(node('p','Numero WhatsApp mancante o non valido per '+person.full_name+'.'));continue;}
  const message='👋 Ciao '+person.full_name+'!\n\n📋 Ti ricordo di caricare il foglio presenze settimanale compilato e firmato.\n📅 Settimana di riferimento '+week+'\n📲 Caricalo su Lavoro Facile:\nhttps://shorturl.at/GlqTY\n\nGrazie!';
  const link=node('a','💬 Apri WhatsApp per '+person.full_name,'doc-button outline');
  link.href='https://wa.me/'+phone+'?text='+encodeURIComponent(message);
  links.append(link);
 }
 links.scrollIntoView({block:'nearest'});
};
$('tabDocs').addEventListener('click',()=>{if(profile?.role==='admin')refreshAdmin();else if(profile?.active)refreshWorker()});
const baseRefreshAdmin=refreshAdmin;
refreshAdmin=async function(){
 await baseRefreshAdmin();
 if(profile?.role!=='admin')return;
 const users=$('pendingUsers');users.replaceChildren();
 for(const p of people.filter(p=>p.role==='worker')){
  const row=node('div',null,'doc-row');row.dataset.workerId=p.id;row.dataset.workerSite=p.site||'';const info=node('div');info.append(node('strong',p.full_name||'Nuova registrazione'),node('small',p.active?'Attivo':'Da abilitare'));const emailLine=node('small',p.login_email?'Email: '+p.login_email:'Email non disponibile: aggiorna l’elenco');emailLine.style.overflowWrap='anywhere';emailLine.style.display='block';info.append(emailLine);
  const controls=node('div'),site=node('select'),phone=node('input');site.className='doc-select';site.setAttribute('aria-label','CDC / committente di '+p.full_name);
  for(const [v,label] of [['N153',"N153 — Corte d’Appello"],['N148','N148 — ENAV'],['N154','N154 - Acquedotto Pugliese']]){const o=node('option',label);o.value=v;site.append(o)}site.value=p.site||'N153';
  const delegationLabel=node('label','Consenti caricamento documenti per colleghi della stessa sede'),delegation=node('input');delegation.type='checkbox';delegation.checked=!!p.can_upload_for_colleagues;delegation.style.width='auto';delegation.setAttribute('aria-label','Consenti invio per colleghi a '+p.full_name);delegationLabel.prepend(delegation);
  const workplace=createWorkplaceSelect(p,site);info.append(node('small',accountSiteLabel(p)));
  phone.className='doc-input';phone.type='tel';phone.value=p.phone||'';phone.placeholder='WhatsApp, es. 393331234567';phone.setAttribute('aria-label','Numero WhatsApp di '+p.full_name);
  controls.append(site,workplace.group,delegationLabel,phone,button(p.active?'Salva modifiche':'Abilita lavoratore',async()=>{
   const phoneValue=phone.value.replace(/[^0-9]/g,'');if(phoneValue&&!/^[0-9]{8,15}$/.test(phoneValue)){msg('Verifica il numero, incluso il prefisso internazionale.');return}
   const {error}=await sb.from('profiles').update({active:true,site:site.value,can_upload_for_colleagues:site.value==='N153'&&delegation.checked,workplace:site.value==='N153'?(workplace.select.value||null):null,phone:phoneValue||null}).eq('id',p.id).select('id').single();if(error)err(error);else{msg('Profilo aggiornato.');await refreshAdmin()}
  }));
  if(p.active)controls.append(button('Disabilita accesso',async()=>{if(!confirm('Disabilitare '+p.full_name+'?'))return;const {error}=await sb.from('profiles').update({active:false}).eq('id',p.id);if(error)err(error);else await refreshAdmin()},true));
  row.append(info,controls);users.append(row);
 }
 if(!users.childNodes.length)users.textContent='Nessuna registrazione lavoratore.';
 const deliveries=$('deliveryList');deliveries.replaceChildren();
 for(const p of people.filter(p=>p.active&&p.role==='worker'&&(!$('adminSite').value||p.site===$('adminSite').value))){
  const current=docs.filter(d=>d.worker_id===p.id&&!docs.some(x=>x.replaces===d.id));
  const final=current.find(d=>d.stage==='final');
  const row=node('div',null,'doc-row');row.append(node('strong',p.full_name),node('small',`${current.filter(d=>['weekly','replacement'].includes(d.stage)&&d.review_status!=='rejected').length} settimane consegnate · Definitivo: ${final?statusLabel[final.review_status]:'MANCANTE'}`));deliveries.append(row);
 }
 if(!deliveries.childNodes.length)deliveries.textContent='Nessun lavoratore attivo nella sede selezionata.';
 const {data,error}=await sb.from('audit_log').select('*').order('created_at',{ascending:false}).limit(100);
 const log=$('auditList');log.replaceChildren();if(error){log.textContent='Impossibile aggiornare lo storico.';return}
 const labels={document_reclassified:'Documento spostato di sezione',supervisor_review:'Comunicazione verificata dal caposervizio',supervisor_authorization:'Autorizzazione caposervizio',upload:'Documento caricato',review:'Documento verificato / richiesta aggiornata',profile_update:'Profilo aggiornato'};
 for(const a of data||[]){const row=node('div',null,'doc-row'),actor=people.find(p=>p.id===a.actor_id);const text=node('div'),d=docs.find(d=>d.id===a.target_id),worker=d?people.find(p=>p.id===d.worker_id):null;
 text.append(node('strong',labels[a.action]||a.action),node('small',dateLabel(a.created_at)+' · '+(actor?.full_name||'Configurazione')));
 if(d)text.append(node('small',(worker?.full_name||d?.recipient_name||'Lavoratore')+' · '+(typeLabel[d.category]||'Documento')));
 if(a.action==='document_reclassified')text.append(node('small',(typeLabel[a.details?.previous_category]||'Sezione precedente')+' → '+(typeLabel[a.details?.category]||'Sezione corretta')+' · In attesa di gestione'));
 if(a.target_id){const details=node('details',null,'file-details');details.append(node('summary','Dettagli'),node('small','Riferimento: '+a.target_id));text.append(details);}
 row.append(text);log.append(row)}
 if(!log.childNodes.length)log.textContent='Nessuna operazione registrata.';
};

/* Drive archive: all OAuth secrets and Google tokens stay in the backend. */
let drivePanel;
async function driveCall(action,extra={}){
 const {data,error}=await authClient.auth.getSession();if(error)throw error;
 if(!data.session){finishLogout('Sessione scaduta. Accedi nuovamente.');throw new Error('Sessione scaduta. Accedi nuovamente.');}
 const response=await fetch(SUPABASE_URL+'/functions/v1/drive-archive',{
  method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+data.session.access_token},
  body:JSON.stringify({action,...extra})
 });
 const result=await response.json();if(response.status===401){finishLogout('Sessione scaduta. Accedi nuovamente.');throw new Error('Sessione scaduta. Accedi nuovamente.');}if(!response.ok)throw new Error(result.error||'Archivio Drive non disponibile.');
 return result;
}
async function reconnectDrive(){if(!adminAllowed())throw Error('Accedi come amministratore per ricollegare Drive.');const r=await driveCall('connect');location.assign(r.url);}
async function refreshDrive(){
 if(profile?.role!=='admin'||!profile.active)return;
 if(!drivePanel){drivePanel=node('section');drivePanel.style.cssText='padding:18px;margin:16px 0;border:1px solid #ddd;border-radius:16px';$('adminOperations').prepend(drivePanel);}
 drivePanel.replaceChildren(node('h3','Archivio Google Drive'));
 const summary=node('p','Verifica del collegamento…'),controls=node('div',null,'doc-toolbar'),list=node('div');drivePanel.append(summary,controls,list);
 try{
  const result=await driveCall('status',{check_connection:true});
  summary.textContent=!result.configured?'Configurazione OAuth da completare nel backend.':!result.connection?'Google Drive non ancora collegato.':result.connectionError?result.connectionError:'Account Google registrato. Se l’archiviazione si blocca, usa Ricollega Google Drive con lo stesso account.';
  if(result.configured){
   controls.append(button(result.connection?'Ricollega Google Drive':'Collega Google Drive',async()=>{
    try{await reconnectDrive()}catch(e){err(e)}
   }));
  }
  controls.append(button('Aggiorna stato',()=>refreshDrive(),true));
  if(result.connection)controls.append(button('Elabora prossimo documento',async()=>{
   try{const r=await driveCall('process');msg(r.archived?'Documento archiviato e riletto correttamente da Drive.':r.error||r.reason||'Nessun documento in attesa.');await refreshDrive()}catch(e){err(e)}
  },true));
  if(!result.configured){const help=node('p','Callback da registrare nel client OAuth Google: '+result.callback);drivePanel.append(help);}
  const labels={pending:'In coda',processing:'Archiviazione in corso',retry:'Ritentativo programmato',archived:'Archiviato e verificato',failed:'Errore: intervento richiesto'};
  for(const j of result.jobs||[]){
   const row=node('div',null,'doc-row'),d=docs.find(x=>x.id===j.document_id),left=node('div');
   const worker=d?people.find(p=>p.id===d.worker_id):null;
   left.append(node('strong',d?(worker?.full_name||d?.recipient_name||'Lavoratore')+' · '+(typeLabel[d.category]||'Documento'):'Documento del '+dateLabel(j.created_at)),node('small',d?stageLabel[d.stage]+' · '+dateLabel(d.created_at):dateLabel(j.created_at)),node('small',(labels[j.status]||j.status)+(j.attempts>1?' · Tentativi: '+j.attempts:'')));
   const detail=node('details',null,'file-details'),detailTitle=node('summary','Dettagli file');
   const original=node('small',d?d.file_name:j.document_id);original.style.overflowWrap='anywhere';detail.append(detailTitle,original);left.append(detail);
   if(j.last_error)left.append(node('small',j.last_error));
   row.append(left);
   if(j.status==='retry'||j.status==='failed')row.append(button('Riprova',async()=>{try{await driveCall('retry',{document_id:j.document_id});await refreshDrive()}catch(e){err(e)}},true));
   list.append(row);
  }
  if(!result.jobs?.length)list.textContent='Nessun documento ancora presente nell’archivio.';
  if((result.jobs||[]).length===200)list.append(node('small','Visualizzati i 200 caricamenti più recenti.'));
  compactList(list,'Documenti Google Drive',{replaceHeading:false,initialOpen:true,controlsAtTop:true});
 }catch(e){summary.textContent='Impossibile aggiornare l’archivio: '+e.message;}
}
const refreshAdminWithUsers=refreshAdmin;
refreshAdmin=async function(){await refreshAdminWithUsers();await refreshDrive();};


const compactListState=new Map();
function compactList(area,label,{collapsible=true,initialOpen=false,replaceHeading=true,controlsAtTop=false}={}){
 const rows=Array.from(area.children).filter(el=>el.classList.contains('doc-row'));
 let state=compactListState.get(label);
 if(!state){state={open:initialOpen,limit:5};compactListState.set(label,state);}
 // Renderers replace only the rows, keeping the section and its controls reusable.
 let wrapper=area.parentElement;
 if(wrapper?.dataset.compactList!==label){
  wrapper=node(collapsible?'details':'div');wrapper.dataset.compactList=label;wrapper.className='compact-list';
  area.before(wrapper);wrapper.append(area);
  if(collapsible){
   const card=wrapper.parentElement,heading=Array.from(card.children).find(el=>/^H[23]$/.test(el.tagName));
   if(heading&&replaceHeading)heading.remove();
   const summary=node('summary');wrapper.prepend(summary);wrapper.open=state.open;
   wrapper.addEventListener('toggle',()=>{state.open=wrapper.open;});
  }
 }
 if(collapsible){wrapper.querySelector('summary').textContent=label+' ('+rows.length+')';if(initialOpen){state.open=true;wrapper.open=true;}}
 wrapper.querySelector('.list-pages')?.remove();
 const controls=node('div',null,'list-pages');
 const update=()=>{
  rows.forEach((row,i)=>{row.hidden=i>=state.limit;});
  controls.replaceChildren();
  if(rows.length>5){
   controls.append(node('small','Visualizzati '+Math.min(state.limit,rows.length)+' di '+rows.length));
   if(state.limit<rows.length)controls.append(button('Mostra altri 5',()=>{state.limit+=5;update();},true));
   if(state.limit>5)controls.append(button('Mostra meno',()=>{state.limit=5;update();area.scrollIntoView({behavior:'smooth',block:'nearest'});},true));
  }
 };
 if(controlsAtTop){
  controls.style.display='flex';
  controls.style.flexWrap='wrap';
  area.before(controls);
 }else wrapper.append(controls);
 update();
}

const refreshAdminCompact=refreshAdmin;
refreshAdmin=async function(){
 await refreshAdminCompact();
 if(profile?.role!=='admin'||!profile.active)return;
 compactList($('reviewedDocs'),'Richieste da autorizzare e documenti gestiti',{initialOpen:docs.some(d=>documentAction(d)==='authorize')});
 compactList($('auditList'),'Storico delle operazioni');
 compactList($('pendingDocs'),'Documenti da verificare',{collapsible:false});
};
async function documentScanStatus(document_id){
 const {data,error}=await authClient.auth.getSession();if(error||!data.session)throw Error('Accedi nuovamente.');
 const r=await fetch(SUPABASE_URL+'/functions/v1/document-scan-archive',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+data.session.access_token},body:JSON.stringify({document_id})});const result=await r.json();if(!r.ok)throw Error(result.error||'Archivio scansione non disponibile.');return result;
}
async function monthlyStatus(action,document_id){
 const {data,error}=await authClient.auth.getSession();if(error||!data.session)throw Error('Accedi nuovamente.');
 const r=await fetch(SUPABASE_URL+'/functions/v1/monthly-presence-archive',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+data.session.access_token},body:JSON.stringify({action,document_id})});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Chiusura mensile non disponibile.');return result;
}
const adminAllowed=()=>!!session&&profile?.role==='admin'&&profile.active;
document.addEventListener('app-session-ready',()=>{
 if(!adminAllowed()||$('r2TestPanel'))return;
 const panel=node('section',null,'card');panel.id='r2TestPanel';
 const status=node('p','Test temporaneo: nessun documento reale verrà utilizzato.');
 status.setAttribute('role','status');
 const control=button('Test connessione Cloudflare R2',async()=>{
  if(!adminAllowed()||control.disabled)return;
  control.disabled=true;status.textContent='Verifica in corso…';
  try{
   const {data,error}=await sb.functions.invoke('r2-connection-test',{body:{}});
   let result=data;
   if(error&&error.context instanceof Response){result=await error.context.json().catch(()=>null);}
   if(!adminAllowed())return;
   if(result&&typeof result.written==='boolean'){
    status.textContent='Scrittura: '+(result.written?'OK':'KO')+' · Lettura: '+(result.read?'OK':'KO')+' · Cancellazione: '+(result.deleted?'OK':'KO')+(result.ok?' · Connessione riuscita.':' · Test non riuscito.');
   }else status.textContent='Test non riuscito: '+(result?.error||error?.message||'Risposta non valida');
  }catch{status.textContent='Test non riuscito: errore di connessione.';}
  finally{control.disabled=false;}
 },true);
 const direct=button('Test trasferimento diretto R2',async()=>{
 if(!adminAllowed()||direct.disabled)return;
 direct.disabled=true;status.textContent='Verifica diretta in corso…';
 let urls=null,w=false,r=false,d=false;
 try{
 const result=await sb.functions.invoke('r2-direct-test',{body:{}});
 if(result.error||!result.data?.put)throw Error('Autorizzazione collegamenti non riuscita');
 urls=result.data;
 const body='R2 connection test';
 w=(await fetch(urls.put,{method:'PUT',headers:{'Content-Type':'text/plain'},body,credentials:'omit',referrerPolicy:'no-referrer'})).ok;
 if(w){const response=await fetch(urls.get,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});r=response.ok&&(await response.text())===body;}
 }catch{}finally{
 if(urls?.remove){try{d=(await fetch(urls.remove,{method:'DELETE',credentials:'omit',referrerPolicy:'no-referrer'})).ok;}catch{}}
 status.textContent='Diretto: scrittura '+(w?'OK':'KO')+' · lettura '+(r?'OK':'KO')+' · cancellazione '+(d?'OK':'KO');
 direct.disabled=false;
 }
 },true);
 const migrate=button('Migra un documento R2 (pilota)',async()=>{
 if(!adminAllowed()||migrate.disabled)return;
 migrate.disabled=true;status.textContent='Ricerca documento da migrare…';
 try{
 const next=await sb.functions.invoke('r2-migrate-document',{body:{action:'next'}});
 if(next.error)throw Error('Ricerca non riuscita');
 if(!next.data?.next){status.textContent='Nessun documento da migrare.';return;}
 const result=await sb.functions.invoke('r2-migrate-document',{body:{document_id:next.data.next}});
 if(result.error||!result.data?.ok){
 const response=result.error?.context;
 const detail=response instanceof Response?await response.json().catch(()=>null):null;
 throw Error('Migrazione non riuscita: '+(detail?.error||result.data?.error||result.error?.message||'risposta non valida')+(response?.status?' (HTTP '+response.status+')':''));
 }
 status.textContent='Copia verificata. Originale conservato. Migrati: '+(next.data.completed+1)+' · Restanti: '+(next.data.remaining-1);
 }catch(e){status.textContent=e.message||'Errore migrazione';}finally{migrate.disabled=false;}
 },true);
 let running=false;
 const bulk=button('Migrazione R2 — avvia / riprendi',async()=>{
 if(!adminAllowed()||running)return;
 running=true;bulk.disabled=true;migrate.disabled=true;stop.disabled=false;
 try{
 for(let i=0;running&&adminAllowed();i++){
 const next=await sb.functions.invoke('r2-migrate-document',{body:{action:'next'}});
 if(next.error)throw Error('Ricerca non riuscita');
 if(!next.data?.next){status.textContent='Migrazione completata.';break;}
 status.textContent='Migrazione in corso · verificati '+next.data.completed+' · restanti '+next.data.remaining;
 const result=await sb.functions.invoke('r2-migrate-document',{body:{document_id:next.data.next}});
 if(result.error||!result.data?.ok){
 const detail=result.error?.context instanceof Response?await result.error.context.json().catch(()=>null):null;
 throw Error(detail?.error||'Trasferimento non riuscito');
 }
 status.textContent='Verificati '+(next.data.completed+1)+' · restanti '+(next.data.remaining-1);
 if((i+1)%20===0){status.textContent+=' · Pausa automatica di 30 secondi.';for(let j=0;j<30&&running&&adminAllowed();j++)await new Promise(resolve=>setTimeout(resolve,1000));}
 await new Promise(resolve=>setTimeout(resolve,1500));
 }
 }catch(e){status.textContent='Migrazione sospesa: '+e.message;}finally{running=false;bulk.disabled=false;migrate.disabled=false;stop.disabled=true;}
 },true);
 const stop=button('Sospendi dopo il documento corrente',()=>{running=false;stop.disabled=true;},true);stop.disabled=true;
 panel.append(control,direct,migrate,bulk,stop,status);$('adminArea').prepend(panel);
});

const automaticScans=createAutoArchiveScanner({client:()=>sb,getSession:()=>session,allowed:adminAllowed,openOriginal:previewArchiveOriginal,monthlyStatus,documentScanStatus,onMonthClosed:()=>refreshAdmin().then(()=>$('archiveRefresh').click()).catch(err)});
const presenceReminders=createPresenceReminders({client:()=>sb,getSession:()=>session,allowed:adminAllowed,getWorkers:()=>people});
const quickPresence=createQuickPresence({client:()=>sb,getSession:()=>session,allowed:adminAllowed,onReconnect:()=>reconnectDrive(),onWhatsAppReminder:presenceReminders.whatsapp,onPushReminder:presenceReminders.push,onSummary:data=>presenceOperations.receive(data)});
const documentEmail=createDocumentEmail({client:()=>sb,getSession:()=>session,getProfile:()=>profile,getWorkers:()=>people});
const presenceOperations=createPresenceOperations({client:()=>sb,getSession:()=>session,allowed:adminAllowed,quickPresence,getWorkers:()=>people});
const archive=createWorkerArchive({client:()=>sb,getSession:()=>session,allowed:adminAllowed,openFile,typeLabel,stageLabel,statusLabel,renderScan:automaticScans.render,onReset:automaticScans.clear,reviewDocument:review,authorizeDocument:authorize,reclassifyDocument,deleteDocument});
const refreshAdminArchive=refreshAdmin;
refreshAdmin=async function(){await refreshAdminArchive();if(adminAllowed()){await archive.setWorkers(people);quickPresence.setWorkers(people);if(adminAllowed()){refreshAdminMenu();adminMessages.refresh(people);await notificationCenter.refresh(true);}}};
const multiPage=createMultiPageCapture({allowed:worker=>!!session&&session.user.id===worker&&profile?.active&&profile.role==='worker',onSubmit:async(file,selected)=>{if(pendingDraft){renderUploadRecovery();throw Error('Riprendi o elimina prima l’invio già pronto.');}await acceptUploadFile(file,{...selected,note:$('docNote').value.trim()});if(pendingDraft)throw Error('Riprendi l’invio dal riquadro di recupero.');}});
const adminMessages=createAdminMessages({getSession:()=>session,getProfile:()=>profile,openSettings:()=>notificationCenter.openSettings()});
const colleagueUpload=createColleagueUpload({getSession:()=>session,getProfile:()=>profile,getClient:()=>sb});
const presenceConsole=createPresenceConsole({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile});
const hourBudget=createHourBudget({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile});
const ocrPilot=createDriveOcrPilot({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile,onOpen:()=>openAdminSection('ocr')});
const leaveCalculator=createLeaveCalculator({getSession:()=>session,getProfile:()=>profile});
const supervisor=createSupervisor({getSession:()=>session,getProfile:()=>profile});
const accountMenu=createAccountMenu({getSession:()=>session,getProfile:()=>profile});
const notificationCenter=createNotificationCenter({getSession:()=>session,onOpenTask:openAdminNotificationTask,onOpenEvent:openNotificationEvent,onOpenPresence:(day,mode)=>dailyPresence.openNotice(day,mode)});
const pushControls=createPushControls({getSession:()=>session,mount:notificationCenter.host,getProfile:()=>profile,openSettings:()=>notificationCenter.openSettings()});
notificationCenter.setControls(pushControls);
const weekChanges=createWeekChanges({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile,onSaved:async mode=>{msg(mode==='day'?'Giornata salvata. La ritrovi nel riepilogo settimanale.':'Settimana confermata.');await dailyPresence.invalidate();await refreshWorker();}});
const dailyPresence=createDailyPresence({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile,weekChanges,onError:err,onNoticeRefresh:()=>notificationCenter.refresh(true)});
const notificationReport=createNotificationReport({getSession:()=>session,getProfile:()=>profile,getClient:()=>sb});
const adminShifts=createAdminShifts({getClient:()=>sb,getSession:()=>session,getProfile:()=>profile});
const presenceUploadMode=createPresenceUploadMode({client:()=>sb,getSession:()=>session,getProfile:()=>profile,isUploading:()=>uploading,onAnnounce:scope=>{adminMessages.prepareMonthly(scope);openAdminSection('messages');}});
const refreshWorkerBeforePresence=refreshWorker;
refreshWorker=async function(){await refreshWorkerBeforePresence();if(profile?.active&&profile.role==='worker'){await dailyPresence.refresh();await presenceUploadMode.refreshWorker();}else presenceUploadMode.clear();};
const refreshAdminBeforePresence=refreshAdmin;
refreshAdmin=async function(){await refreshAdminBeforePresence();if(adminAllowed()){await presenceUploadMode.refreshAdmin();await weekChanges.refreshAdmin({mount:$('adminOperations'),documents:docs,people,month:$('adminMonth').value,site:$('adminSite').value});await adminShifts.refresh({mount:$('adminOperations'),people,site:$('adminSite').value});await notificationReport.refresh({mount:$('adminOperations'),site:$('adminSite').value});refreshAdminMenu();await documentEmail.refresh();await presenceOperations.refresh();}};
const appReady=boot().catch(err).finally(()=>{requestAnimationFrame(()=>requestAnimationFrame(()=>window.finishAppStartup?.()));});











setupOpenedPushNotice(appReady,{onOpenNotice:async notice=>{
 if(!session)return 'pending';
 if(notice?.eventKey?.startsWith('admin-presence:')){await notificationCenter.openPresenceReviewNotice(notice.eventKey);return true;}
 return openNotificationEvent(notice?.eventKey);
}});
async function openNotificationEvent(eventKey){
 const match=String(eventKey||'').match(/^(admin_review|admin_authorization|admin_registration):([0-9a-f-]{36})(?::|$)/i);
 if(!match)return false;
 if(!session)return 'pending';
 if(!adminAllowed())throw Error('Accedi con l’account amministratore per gestire questo avviso.');
 const kind={admin_review:'review',admin_authorization:'authorization',admin_registration:'registration'}[match[1]];
 const table=kind==='registration'?'profiles':'documents';
 const {data,error}=await sb.from(table).select('*').eq('id',match[2]).maybeSingle();
 if(error)throw error;if(!data)throw Error('L’elemento non è più disponibile.');
 const currentKind=kind==='registration'?kind:documentAction(data)==='authorize'?'authorization':kind;
 await openAdminNotificationTask({task_kind:currentKind,target_id:data.id,month:data.month,site:data.site});
 return true;
}
document.addEventListener('presence-record-saved',()=>notificationCenter.refresh(true));



async function openAdminNotificationTask(task){
 if(!adminAllowed())throw Error('Accedi come amministratore.');
 if(['presence_day','presence_week'].includes(task.task_kind)){
  $('docsApp').classList.remove('hidden');$('calcApp').classList.add('hidden');$('tabDocs').classList.add('active');$('tabCalc').classList.remove('active');$('showOperations').click();openAdminSection('presence',{focus:false});await presenceConsole.openReviewTask(task);await notificationCenter.markTaskRead(task);return;
 }
 // Switch existing sections without starting duplicate refresh requests.
 $('docsApp').classList.remove('hidden');$('calcApp').classList.add('hidden');$('tabDocs').classList.add('active');$('tabCalc').classList.remove('active');
 $('showOperations').click();
 if(task.month)$('adminMonth').value=task.month;
 $('adminSite').value=task.site&&[...$('adminSite').options].some(o=>o.value===task.site)?task.site:'';
 await refreshAdmin();if(!adminAllowed())return;
 const row=revealAdminTask(task.task_kind,task.target_id);
 if(!row)throw Error('Questa attività è già stata gestita o sostituita. Aggiorna l’elenco.');
 // Expand the existing compact list so even an older account can be reached.
 for(let parent=row.parentElement;parent;parent=parent.parentElement){if(parent.tagName==='DETAILS')parent.open=true;if(parent.hasAttribute('data-admin-worker'))parent.hidden=false;}
 if(task.task_kind!=='registration'){
  const document=docs.find(d=>d.id===task.target_id);
  if(document){
   const popup=await openFile(document);
   if(popup?.open){
    const bar=popup.querySelector('nav');
    const add=(label,action)=>{const control=button(label,async()=>{control.disabled=true;try{if(await action()===false)return;popup.close();await notificationCenter.refresh(true);}finally{control.disabled=false;}},true);bar.append(control);};
    if(documentAction(document)==='review'){add('Verifica',()=>review(document,'verified'));add('Respingi',()=>review(document,'rejected'));}
    else if(documentAction(document)==='authorize'){add('Autorizzare',()=>authorize(document,'approved'));add('Non autorizzare',()=>authorize(document,'denied'));}
   }
   await notificationCenter.markTaskRead(task);
   return;
  }
 }
 await notificationCenter.markTaskRead(task);
 row.tabIndex=-1;row.scrollIntoView({behavior:'smooth',block:'center'});row.focus({preventScroll:true});row.animate([{backgroundColor:'#d9f3e6'},{backgroundColor:'transparent'}],{duration:2500});
}





















