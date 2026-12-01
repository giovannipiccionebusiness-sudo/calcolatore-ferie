import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {combineScannedRequests,requestsPdfName,scannedPdfWriter} from '../scanned-requests-pdf.js';
const jpeg=execFileSync('python',['-c',`from PIL import Image,ImageDraw
import sys
im=Image.new('RGB',(600,850),'white');d=ImageDraw.Draw(im)
d.rectangle((20,20,580,830),outline='black',width=2)
d.text((40,45),'RICHIESTA L104 - DOCUMENTO FITTIZIO',fill='black')
for y in range(120,600,45): d.line((40,y,560,y),fill=(160,160,160),width=1);d.text((45,y-15),'Dati del lavoratore - richiesta firmata',fill='black')
d.line([(70,730),(120,710),(100,750),(180,720),(220,740),(330,710),(440,735)],fill=(20,40,150),width=3)
d.text((40,780),'FIRMA - NON TAGLIARE',fill='black');im.save(sys.stdout.buffer,format='JPEG',quality=95)`]);
let scanCount=0,destroyed=0,rendered=[],loaded=[],progress=[];
const docs=[{id:'photo',file_name:'foto.jpg'},{id:'pdf12',file_name:'dodici.pdf'},{id:'landscape',file_name:'orizzontale.jpg'},{id:'embedded',file_name:'due.pdf'}];
const result=await combineScannedRequests({documents:docs,site:'N153',load:async d=>{loaded.push(d.id);return new Blob([d.id==='photo'||d.id==='landscape'?jpeg:'%PDF-fixture'],{type:d.file_name.endsWith('.pdf')?'application/pdf':'image/jpeg'});},onProgress:p=>progress.push(p),scan:async()=>{scanCount++;return {file:new Blob([jpeg],{type:'image/jpeg'}),width:scanCount===14?850:600,height:scanCount===14?600:850,cropped:scanCount!==1};},openPdf:async()=>{const embedded=loaded.at(-1)==='embedded';return {promise:Promise.resolve({numPages:embedded?2:12,getAttachments:async()=>embedded?{a:{filename:'pagina-originale-1.jpg',content:jpeg},b:{filename:'pagina-originale-2.jpg',content:jpeg}}:null,getPage:async n=>({n})}),destroy:async()=>{destroyed++;}};},renderPage:async p=>{rendered.push(p.n);return new Blob([jpeg],{type:'image/jpeg'});}});
assert.equal(result.file.name,'RICHIESTE L104 - CDC N153.pdf');assert.equal(result.documentCount,4);assert.equal(result.pageCount,16);assert.equal(scanCount,16);assert.equal(rendered.length,12);assert.equal(destroyed,2);assert.equal(result.uncertain.length,1);assert.equal(result.uncertain[0].pdfPage,1);assert.deepEqual(loaded,docs.map(d=>d.id));assert(progress.some(p=>p.page===12));
const dir=tmpdir()+'/lavoro-facile-pdf-tests';await mkdir(dir,{recursive:true});const path=dir+'/RICHIESTE_L104_CDC_N153.pdf';await writeFile(path,new Uint8Array(await result.file.arrayBuffer()));const info=JSON.parse(execFileSync('python',['-c',`import sys,json,fitz
p=fitz.open(sys.argv[1]);p[0].get_pixmap(matrix=fitz.Matrix(1,1)).save(sys.argv[2]);print(json.dumps({'pages':len(p),'title':p.metadata['title'],'attachments':p.embfile_count(),'landscape':p[13].rect.width>p[13].rect.height}))`,path,dir+'/preview.png'],{encoding:'utf8'}));assert.equal(info.pages,16);assert.equal(info.title,'RICHIESTE L104 - CDC N153');assert.equal(info.attachments,0);assert(info.landscape);
await assert.rejects(()=>combineScannedRequests({documents:docs,site:'N153',load:async()=>{throw Error('Missing document')}}),/Missing document/);await assert.rejects(()=>combineScannedRequests({documents:docs,site:'N153',guard:()=>{throw Error('Session changed')},load:async()=>null}),/Session changed/);assert.throws(()=>scannedPdfWriter('Empty').finish(),/Nessuna pagina/);assert.equal(requestsPdfName('N148'),'RICHIESTE L104 - CDC N148.pdf');
console.log('PASS single named PDF, all 16 pages including >10-page source, embedded originals, A4 orientation, review flags, no embedded sources, parse/render, atomic errors and session guards');console.log('Visual fixture: '+dir+'/preview.png');
