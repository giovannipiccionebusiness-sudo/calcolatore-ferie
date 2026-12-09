import {SUPABASE_URL,SUPABASE_ANON_KEY} from './config.js';
import {appConfirm} from './app-dialog.js?v=37';
import {presenceFiles,weekLabel,weekKey} from './quick-presence-core.js?v=142';
export function missingSheetMessage(person,month,period,alreadyPresent=false){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||period!=='final'&&(weekKey(period)!==period||period.slice(0,7)!==month))throw Error('Periodo non valido.');
 const reference=period==='final'?'il foglio presenze definitivo di '+new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')):'il foglio presenze della settimana dal '+weekLabel(period).replace(' – ',' al ');
 return 'Ciao '+person.label+'! '+(alreadyPresent?'Ti chiedo di caricare ':'Ti ricordo di caricare ')+reference+(alreadyPresent?', aggiornato':'')+', compilato e firmato, su Lavoro Facile: https://shorturl.at/GlqTY Grazie!';
}
export function whatsappSheetMessage(person,month,period,alreadyPresent=false){
 missingSheetMessage(person,month,period,alreadyPresent);
 const name=String(person.given_name||'').replace(/[\r\n*]/g,' ').replace(/\s+/g,' ').trim().toLocaleLowerCase('it-IT').replace(/(^|[\s’-])\p{L}/gu,letter=>letter.toLocaleUpperCase('it-IT'));
 const reference=period==='final'?'📆 *Mese: '+new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'))+'*':'📆 *Settimana dal '+weekLabel(period).replace(' – ',' al ')+'*';
 return ['📋 *LAVORO FACILE · PROMEMORIA PRESENZE*','',(name?'Ciao *'+name+'*! 👋':'Ciao! 👋'),'',reference,'',alreadyPresent?'🔄 Ti chiedo di inviare il *foglio presenze aggiornato*.':period==='final'?'📄 Ti ricordo di caricare il *foglio presenze definitivo del mese*.':'📄 Ti ricordo di caricare il *foglio presenze settimanale*.','', '✅ Controlla che sia *compilato e firmato*.','📸 Invia una foto nitida oppure un PDF leggibile.',...(alreadyPresent&&period!=='final'?['↪️ Nell’app premi *Sostituisci foglio presenze settimanale*.']:[]),'','📲 *Apri Lavoro Facile:*','https://shorturl.at/GlqTY','','Grazie per la collaborazione! 🙏'].join('\n');
}
export function reminderWhatsAppUrl(phone,message){
 let number=String(phone||'').replace(/\D/g,'').replace(/^00/,'');if(/^3\d{8,9}$/.test(number))number='39'+number;
 if(!/^[1-9]\d{7,14}$/.test(number))throw Error('Numero WhatsApp mancante o non valido. Inserisci il prefisso internazionale.');
 return 'https://wa.me/'+number+'?text='+encodeURIComponent(message);
}
export function createPresenceReminders({client,getSession,allowed,getWorkers}){
 const requests=new Map();
 function ensure(actor){if(!allowed()||!actor||getSession()?.user.id!==actor)throw Error('Sessione cambiata. Accedi come amministratore.');}
 function account(person){return getWorkers().find(p=>p.id===(person.account_id||person.id)&&p.role==='worker'&&p.site===person.site);}
 function whatsapp({person,month,period,sheetPresent=false}){const actor=getSession()?.user.id;ensure(actor);const message=whatsappSheetMessage(person,month,period,sheetPresent),worker=account(person);let phone=worker?.phone||person.phone;if(!phone)phone=prompt('Numero WhatsApp di '+person.label+' (con prefisso internazionale):');if(phone===null)return '';ensure(actor);return reminderWhatsAppUrl(phone,message);}
 async function push({person,month,period,isCurrent}){
  const actor=getSession()?.user.id,current=()=>{ensure(actor);if(isCurrent&&!isCurrent())throw Error('Lavoratore o periodo cambiato.');};current();const worker=account(person);if(!worker?.active)throw Error('Notifica push non disponibile: il lavoratore deve avere un account attivo. Puoi usare WhatsApp.');
  missingSheetMessage(person,month,period);
  const collected=[];for(let offset=0;;offset+=200){const r=await client().from('documents').select('*').eq('category','presenze').eq('worker_id',worker.id).eq('month',month).order('id').range(offset,offset+199);current();if(r.error)throw r.error;collected.push(...r.data);if(r.data.length<200)break;}
  const alreadyPresent=!!presenceFiles(collected,{account_id:worker.id},month,period).length,message=missingSheetMessage(person,month,period,alreadyPresent);
  if(!await appConfirm('Inviare il sollecito soltanto a '+person.label+'?\n\n'+(alreadyPresent?'Esiste già un caricamento per questo periodo: verrà richiesta una versione aggiornata.\n\n':'')+message+'\n\nResterà nella campanella; la notifica sul telefono arriverà ai dispositivi abilitati.'))return '';
  current();if(!alreadyPresent){const r=await client().rpc('send_missing_presence_reminders',{p_month:month,p_period:period,p_site:worker.site,p_workers:[worker.id]});current();if(r.error)throw r.error;if(!r.data.saved)return 'Sollecito già registrato, foglio già presente o caricamento chiuso. Nessun duplicato inviato.';return r.data.queued_devices?'Sollecito salvato nella campanella. Notifica push accodata su '+r.data.queued_devices+' dispositivi.':'Sollecito salvato nella campanella. Nessun dispositivo push abilitato per questo lavoratore.';}const key=[actor,worker.id,month,period,alreadyPresent?'updated':'missing'].join(':');if(!requests.has(key))requests.set(key,crypto.randomUUID());const session=getSession();
  const response=await fetch(SUPABASE_URL+'/functions/v1/app-web-push',{method:'POST',headers:{'Content-Type':'application/json',apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'admin_send',kind:'custom',worker:worker.id,site:worker.site,month,message,request_id:requests.get(key)}),signal:AbortSignal.timeout(15000)}),data=await response.json();current();if(!response.ok)throw Error(data.error||'Invio non riuscito. Riprova.');
  if(data.duplicate)return 'Sollecito per questo periodo già registrato. Nessun duplicato inviato.';
  return data.queued_devices?'Sollecito salvato nella campanella. Notifica push accodata su '+data.queued_devices+' dispositivi.':'Sollecito salvato nella campanella. Nessun dispositivo push abilitato per questo lavoratore.';
 }
 return {whatsapp,push};
}
