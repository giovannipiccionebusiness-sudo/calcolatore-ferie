importScripts('./push-sw.js?v=82');

const PREFIX='ferie-facili-production-';
const CACHE=PREFIX+'20261230-worker-presence-browser-v189';
const FILES=['./presence-upload-browser.js?v=189','./worker-document-dialog.js?v=167','./document-classification.js?v=188','./scan-frame.js?v=166','./scanned-requests-pdf.js?v=166','./email-attachments.js?v=158','./document-email.js?v=186','./document-email-core.js?v=158','./presence-operations.js?v=176','./upload-feedback.js?v=153','./presence-upload-mode.js?v=172','./presence-reminders.js?v=176','./document-workflow.js?v=147','./employment-core.js?v=145','./consultation-store.js?v=143','./quick-presence.js?v=189','./quick-presence-core.js?v=142','./document-viewer.js?v=165','./informazioni.html','./privacy.html','./termini.html','./public-info.css','./drive-ocr-core.js?v=132','./drive-ocr-ui.js?v=133','./document-viewer.js?v=165','./document-download.js?v=186','./presence-inline-core.js?v=112','./presence-draft-core.js?v=100','./notification-report.js?v=153','./notification-report-core.js?v=153','./supervisor.js?v=161','./presence-acquire-core.js?v=99','./week-changes.js?v=105','./week-changes-core.js?v=83','./week-changes.css?v=104','./daily-presence.js?v=86','./admin-shifts.js?v=82','./shift-core.js?v=82','./moduli/foglio-presenze.pdf','./moduli/richiesta-ferie-rol.pdf','./moduli/permessi-legge-104.pdf','./moduli/comunicazione-cambio-email.pdf','./presence-ui.js?v=133','./attendance-reader-core.js?v=75','./presence-core.js?v=100','./presence.css?v=112','./app-version.js?v=189','./version.json','./colleague-upload.js?v=185','./hour-budget-core.js?v=70','./hour-budget-ui.js?v=133','./workplaces.js?v=61','./camera-perspective.js?v=60','./leave-ui.js?v=136','./leave-core.js?v=136','./leave-parser.js?v=54','./vendor/decimal.js','./vendor/fflate.js','./account-menu.js?v=50','./notification-center.js?v=163','./push-notice-store.js?v=46','./push-open-notice.js?v=107','./admin-messages.js?v=153','./push-notifications.js?v=111','./push-sw.js?v=82','./icons/notification-badge.png?v=43','./live-camera.js?v=60','./live-camera.css?v=60','./live-detector.js?v=42','./admin-menu.js?v=156','./worker-menu.js?v=167','./install-app.js?v=49','./app-dialog.js?v=37','./pdf-scan.js?v=35','./multipage.js?v=66','./','./index.html','./app.js?v=189','./password-recovery.js?v=59','./archive.js?v=188','./auto-scan.js?v=187','./scanner-core.js?v=35','./edge-crop.js?v=35','./paper-clean.js?v=35','./upload-draft.js?v=35','./config.js','./manifest.webmanifest','./icons/logo-dussmann.png','./icons/icon-192.png','./icons/icon-512.png','./icons/apple-touch-icon.png'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(CACHE);let done=0;const files=[...new Set(FILES)];
 const report=async()=>{try{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows)if(client.url.startsWith(self.registration.scope))client.postMessage({type:'APP_UPDATE_PROGRESS',done,total:files.length});}catch{}};
 await report();for(let start=0;start<files.length;start+=4){await Promise.all(files.slice(start,start+4).map(async file=>{await cache.add(file);done++;await report();}));}
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 if(url.pathname.endsWith('/version.json')){e.respondWith(fetch(e.request,{cache:'no-store'}));return;}
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match(e.request)));
});


































