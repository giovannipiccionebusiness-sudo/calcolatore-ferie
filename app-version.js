// Updates are offered only when newer code is available; work is never reloaded automatically.
export const APP_VERSION=145;
export const APP_VERSION_LABEL='9.55';
export function installVersionControls(){
 const footer=document.createElement('footer');footer.className='app-version-footer';footer.textContent='Lavoro Facile · Versione '+APP_VERSION_LABEL;
 (document.querySelector('main')||document.body).append(footer);
 const style=document.createElement('style');style.textContent='.app-version-footer{text-align:center;margin:24px 0 8px;color:#72827f;font:12px system-ui}.app-update-dialog{box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:85dvh;overflow:auto;padding:24px;border:0;border-radius:22px;background:#fff;color:#173f3a;box-shadow:0 18px 60px #0004}.app-update-dialog::backdrop{background:#102d3299}.app-update-dialog h2{font-size:22px;margin:0 0 14px}.app-update-dialog p{line-height:1.5}.app-update-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}.app-update-actions button{flex:1;min-height:46px;padding:12px;border:1px solid #badbd2;border-radius:12px;background:#eff9f6;color:#075d52;font:inherit;font-weight:700;cursor:pointer}.app-update-actions button:last-child{background:#087e71;color:#fff}';document.head.append(style);
 let latest=APP_VERSION,dismissed=0,dialog=null,checking=false,important=false,releaseTitle='',releaseMessage='',acknowledged=0;
 try{acknowledged=Number(localStorage.getItem('lavoro-facile-update-confirmed'))||0;}catch{}
 function offer(){
  if(!(latest>APP_VERSION||important&&latest===APP_VERSION&&acknowledged<latest)||latest<=dismissed||dialog||document.visibilityState==='hidden'||document.querySelector('dialog[open]'))return;
  const previous=document.activeElement,offered=latest;dialog=document.createElement('dialog');dialog.className='app-update-dialog';dialog.setAttribute('aria-labelledby','appUpdateTitle');
  const title=document.createElement('h2');title.id='appUpdateTitle';title.textContent=releaseTitle||'È disponibile un aggiornamento';
  const text=document.createElement('p');text.textContent=releaseMessage||'Salva le modifiche ai moduli prima di aggiornare. I dati già salvati e le bozze dei documenti vengono conservati.';
  const status=document.createElement('p');status.setAttribute('role','status');const actions=document.createElement('div'),later=document.createElement('button'),update=document.createElement('button');actions.className='app-update-actions';later.type=update.type='button';later.textContent='Più tardi';update.textContent='Aggiorna ora';
  const progress=document.createElement('progress');progress.max=100;progress.hidden=true;progress.setAttribute('aria-label','Avanzamento aggiornamento');progress.style.cssText='display:block;width:100%;height:18px;accent-color:#087e71;margin:12px 0';progress.style.display='none';
  let updating=false;
  function close(){if(updating)return;dismissed=Math.max(dismissed,offered);const current=dialog;dialog=null;if(current?.open)current.close();current?.remove();if(previous?.isConnected)previous.focus({preventScroll:true});}
  later.onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  update.onclick=async()=>{
   if(updating)return;updating=true;later.disabled=update.disabled=true;status.textContent='Preparazione aggiornamento…';progress.hidden=false;progress.style.display='block';progress.removeAttribute('value');
   const serviceWorkerEvents=navigator.serviceWorker;
   const onProgress=event=>{const p=event.data;if(p?.type!=='APP_UPDATE_PROGRESS'||!Number.isInteger(p.done)||!Number.isInteger(p.total)||p.total<1||p.done<0||p.done>p.total)return;progress.value=Math.min(95,Math.round(p.done/p.total*95));status.textContent='Scaricamento aggiornamento: '+p.done+' di '+p.total+' file · '+Math.round(p.done/p.total*100)+'%';};
   serviceWorkerEvents?.addEventListener('message',onProgress);
   try{
    const serviceWorker=navigator.serviceWorker,registration=await serviceWorker?.getRegistration();
    if(registration&&serviceWorker){
     const currentController=serviceWorker.controller;
     const controllerChanged=new Promise(resolve=>{
      if(!currentController){resolve(true);return;}
      const finish=value=>{clearTimeout(timer);serviceWorker.removeEventListener('controllerchange',onChange);resolve(value);};
      const onChange=()=>finish(true),timer=setTimeout(()=>finish(false),15000);
      serviceWorker.addEventListener('controllerchange',onChange,{once:true});
     });
     status.textContent='Ricerca e scaricamento dei file aggiornati…';await registration.update();
     if(!await controllerChanged){
      // Keep the registration: unregistering can invalidate push subscriptions.
      if(window.caches){const names=await caches.keys();await Promise.all(names.filter(name=>name.startsWith('ferie-facili-production-')).map(name=>caches.delete(name)));}
     }
    }
   }catch{/* The versioned reload below fetches the current app files. */}
   serviceWorkerEvents?.removeEventListener('message',onProgress);progress.value=100;status.textContent='Aggiornamento pronto · 100%. Riapertura dell’app…';await new Promise(resolve=>setTimeout(resolve,300));
   acknowledged=Math.max(acknowledged,offered);try{localStorage.setItem('lavoro-facile-update-confirmed',String(acknowledged));}catch{}
   const url=new URL(location.href);url.searchParams.set('versione',String(latest));url.searchParams.set('aggiornamento',String(Date.now()));location.replace(url.href);
  };
  actions.append(later,update);dialog.append(title,text,status,progress,actions);document.body.append(dialog);dialog.showModal();later.focus();
 }
 async function check(){if(checking||document.visibilityState==='hidden')return;checking=true;try{const r=await fetch('./version.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok){const data=await r.json();if(Number.isInteger(data.version)&&data.version>=latest){latest=data.version;important=data.important===true;releaseTitle=typeof data.title==='string'?data.title.slice(0,160):'';releaseMessage=typeof data.message==='string'?data.message.slice(0,1500):'';}}offer();}catch{/* Offline checks must not interrupt work. */}finally{checking=false;}}
 document.addEventListener('visibilitychange',check);window.addEventListener('focus',check);document.addEventListener('close',offer,true);navigator.serviceWorker?.addEventListener('controllerchange',check);setInterval(check,300000);check();
 return {check};
}
export const versionControls=installVersionControls();

















