export function validEmail(value){return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value);}
export function select104Documents(rows,site,month){const scoped=rows.filter(d=>d.site===site&&d.month===month&&d.category==='legge104'&&d.review_status!=='rejected'),replaced=new Set(scoped.map(d=>d.replaces).filter(Boolean));return scoped.filter(d=>d.review_status!=='rejected'&&!replaced.has(d.id));}
export function emailDraft({site,month,recipient,email,sender,count,parts=1,packaging='pdf'}){
 if(!['N148','N153','N154'].includes(site)||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||!validEmail(email)||/[\r\n]/.test(recipient||''))throw Error('CDC, mese o destinatario non validi.');
 const label=new Date(month+'-15T12:00:00Z').toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}),subject='Moduli Legge 104 – '+site+' – '+label;
 const body='Buongiorno'+(recipient?' '+recipient:'')+',\n\nin allegato trasmetto i moduli Legge 104 relativi al CDC '+site+' per il mese di '+label+'.\n\nDocumenti: '+count+'. '+(packaging==='pdf'?'Le richieste sono raccolte nel PDF unico allegato.':packaging==='originals'?'I moduli sono allegati singolarmente.':parts===1?'I moduli sono raccolti nel file ZIP allegato.':'I moduli sono raccolti nei '+parts+' file ZIP allegati.')+'\n\nCordiali saluti,\n'+(sender||'');
 return {email,subject,body,mailto:'mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body.replace(/\r?\n/g,'\r\n'))};
}
export function cleanEmailFileName(value){return String(value||'Documento').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'_').slice(0,100)||'Documento';}
