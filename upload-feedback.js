import {weekLabel} from './quick-presence-core.js?v=142';
export function uploadReference(payload,name='Lavoratore'){
 const type={presenze:'Foglio presenze',ferie:'Ferie',rol:'ROL',malattia:'Malattia',legge104:'Legge 104',congedo_parentale:'Congedo parentale'}[payload.category]||'Documento';
 const period=['weekly','replacement'].includes(payload.stage)&&payload.week_ending? 'Settimana '+weekLabel(payload.week_ending):'Mese '+payload.month;
 return name+' · '+type+' · '+period+' · '+({weekly:'Aggiornamento settimanale',replacement:'Sostituzione settimanale',final:'Definitivo mensile',request:'Modulo firmato'}[payload.stage]||payload.stage);
}
export function qualityWarnings({width,height,mean,contrast,edges}){
 const out=[];if(Math.min(width,height)<650)out.push('La foto ha una risoluzione bassa: i caratteri potrebbero essere poco leggibili.');
 if(mean<45||mean>245)out.push('La foto potrebbe essere troppo scura o troppo chiara.');
 if(contrast<16||edges<12)out.push('La foto potrebbe essere sfocata o avere poco contrasto.');return out;
}
export async function inspectUploadImage(file){
 if(!file.type.startsWith('image/')||typeof createImageBitmap!=='function')return [];
 let bitmap;try{bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=320;canvas.height=Math.max(2,Math.round(bitmap.height/bitmap.width*320));canvas.height=Math.min(canvas.height,640);const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data,g=[];let sum=0,sq=0,edge=0;for(let i=0;i<data.length;i+=4){const v=(data[i]+data[i+1]+data[i+2])/3;g.push(v);sum+=v;sq+=v*v;}for(let y=1;y<canvas.height-1;y++)for(let x=1;x<canvas.width-1;x++){const i=y*canvas.width+x;edge+=Math.abs(4*g[i]-g[i-1]-g[i+1]-g[i-canvas.width]-g[i+canvas.width]);}const mean=sum/g.length;return qualityWarnings({width:bitmap.width,height:bitmap.height,mean,contrast:Math.sqrt(sq/g.length-mean*mean),edges:edge/((canvas.height-2)*(canvas.width-2))});}catch{return ['Controllo automatico della foto non disponibile: verifica che tutte le righe siano leggibili.'];}finally{bitmap?.close();}
}
export function uploadDuplicates(documents,payload){return documents.filter(d=>d.id!==payload.id&&d.category===payload.category&&d.review_status!=='rejected'&&(payload.category!=='presenze'?d.file_name===payload.file_name:payload.stage==='final'?d.stage==='final':['weekly','replacement'].includes(d.stage)&&d.week_ending===payload.week_ending));}
export function showUploadReceipt({mount,payload,name,onOpen}){
 document.getElementById('uploadReceipt')?.remove();const card=document.createElement('section');card.id='uploadReceipt';card.className='card';card.setAttribute('role','status');card.style.cssText='border:2px solid #087c70;background:#effaf4;padding:18px';
 for(const [tag,text]of [['h3','✓ Caricamento completato'],['p',uploadReference(payload,name)],['p',['ferie','rol'].includes(payload.category)?'Richiesta ricevuta, in attesa di autorizzazione.':'Documento ricevuto, in attesa di verifica.']]){const e=document.createElement(tag);e.textContent=text;card.append(e);}if(onOpen){const b=document.createElement('button');b.type='button';b.className='doc-button outline';b.textContent='Apri il documento inviato';b.onclick=onOpen;card.append(b);}mount.prepend(card);card.scrollIntoView({block:'nearest'});return card;
}
