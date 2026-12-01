import {validEmail,cleanEmailFileName} from './document-email-core.js?v=158';
function base64(bytes){let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(binary);}
const wrapped=bytes=>base64(bytes).match(/.{1,76}/g)?.join('\r\n')||'';
function encodedHeader(value){const words=[];let word='';for(const char of value){if(new TextEncoder().encode(word+char).length>42){words.push('=?UTF-8?B?'+base64(new TextEncoder().encode(word))+'?=');word='';}word+=char;}if(word)words.push('=?UTF-8?B?'+base64(new TextEncoder().encode(word))+'?=');return words.join('\r\n ');}
export function sharingData(draft,files){return {files,title:draft.subject,text:'Destinatario: '+draft.email+'\n\n'+draft.body};}
export async function makeEmailFile({draft,files,name='Moduli_Legge104.eml',guard=()=>{}}){
 if(!validEmail(draft.email)||/[\r\n]/.test(draft.subject))throw Error('Intestazione email non valida.');
 const boundary='lf-'+crypto.randomUUID(),lines=['X-Unsent: 1','To: '+draft.email,'Subject: '+encodedHeader(draft.subject),'Date: '+new Date().toUTCString(),'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrapped(new TextEncoder().encode(draft.body))];
 for(const file of files){guard();const bytes=new Uint8Array(await file.arrayBuffer());guard();const filename=cleanEmailFileName(file.name),fallback=filename.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,'_').replace(/["\\]/g,'_'),utf8=encodeURIComponent(filename).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),mime=/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(file.type)?file.type:'application/octet-stream';
  lines.push('--'+boundary,'Content-Type: '+mime,'Content-Disposition: attachment; filename="'+fallback+'";',' filename*=UTF-8\'\''+utf8,'Content-Transfer-Encoding: base64','',wrapped(bytes));
 }
 lines.push('--'+boundary+'--','');guard();return new File([lines.join('\r\n')],name,{type:'message/rfc822'});
}
