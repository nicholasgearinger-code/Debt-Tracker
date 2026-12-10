(function(){
 const url=window.CLEARPATH_SUPABASE_URL, key=window.CLEARPATH_SUPABASE_ANON_KEY;
 const configured=Boolean(url&&key&&window.supabase);
 const api=window.ClearPathAuth={configured,ready:false};
 if(!configured)return;
 const client=window.supabase.createClient(url,key);
 const $=id=>document.getElementById(id);
 const authPanel=$('cp-auth'),account=$('cp-account'),status=$('cp-auth-status');
 authPanel.hidden=false;
 let user=null, timer=null, busy=false, pending=null, generation=0, lastSaved=null, revision=null, blocked=false;
 const sync=document.createElement('span');sync.setAttribute('role','status');sync.style.cssText='font-size:12px;font-weight:600;white-space:normal';account.insertBefore(sync,$('cp-signout'));
 function state(label,color='#a09fc0'){sync.textContent=label;sync.style.color=color;}
 function saved(){state('Cloud saved · '+new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}),'#34d399');}
 function draftKey(){return 'clearpath_pending_'+user.id;}
 function keepDraft(){try{localStorage.setItem(draftKey(),JSON.stringify({revision,data:pending}));return true;}catch(e){state('Local backup failed — keep this page open','#f87171');return false;}}
 function clearDraft(){try{localStorage.removeItem(draftKey());}catch(e){}}
 function conflict(){blocked=true;state('Conflict — newer cloud data; local draft retained','#fbbf24');}
 async function refreshCloud(){if(!api.ready||!user||pending||busy||blocked||dialog.open)return;const run=generation;try{const {data,error}=await client.from('user_finances').select('data,revision').eq('user_id',user.id).maybeSingle();if(error||run!==generation||pending||busy)return;if(data&&data.revision!==revision){api.ready=false;revision=data.revision;apply(data.data);lastSaved=JSON.stringify(localSnapshot());api.ready=true;state('Updated from cloud','#34d399');}}catch(e){}}
 function message(s){status.textContent=s;}
 function localSnapshot(){return {debts:JSON.parse(localStorage.getItem('clearpath_debts')||'[]'),budget:JSON.parse(localStorage.getItem('clearpath_budget')||'[]'),bills:JSON.parse(localStorage.getItem('clearpath_bills')||'[]')};}
 function apply(d){const data={debts:Array.isArray(d?.debts)?d.debts:[],budget:Array.isArray(d?.budget)?d.budget:[],bills:Array.isArray(d?.bills)?d.bills:[]};for(const k of ['debts','budget','bills'])localStorage.setItem('clearpath_'+k,JSON.stringify(data[k]));window.ClearPathBoot(data);}
 async function enter(session){
   if(api.ready && user?.id===session?.user?.id)return;
   const run=++generation; api.ready=false;if(dialog.open)dialog.close();if(profile.open)profile.close();user=session?.user||null;
   if(!user){authPanel.hidden=false;account.style.display='none';message('');return;}
   try{
     const {data,error}=await client.from('user_finances').select('data,revision').eq('user_id',user.id).maybeSingle();
     if(error)throw error;
     if(run!==generation)return;
     const d=data?.data||{debts:[],budget:[],bills:[]};
     if(!localStorage.getItem('clearpath_legacy_backup')){
       const legacy=localSnapshot();
       if(['debts','budget','bills'].some(k=>legacy[k].length))localStorage.setItem('clearpath_legacy_backup',JSON.stringify(legacy));
     }
     revision=data?.revision??null;pending=null;blocked=false;apply(d);lastSaved=JSON.stringify(localSnapshot());
     api.ready=true;state('Cloud connected','#34d399');
     try{const draft=JSON.parse(localStorage.getItem(draftKey())||'null');if(draft?.data){pending=draft.data;if(draft.revision!==revision){conflict();}else{api.ready=false;apply(pending);api.ready=true;state('Unsaved changes — retrying','#fbbf24');timer=setTimeout(flush,100);}}}catch(e){}authPanel.hidden=true;account.style.display='flex';$('cp-user-email').textContent=user.email||'Signed in';
   }catch(e){authPanel.hidden=false;message('Unable to load private account data: '+e.message);}
 }
 async function flush(){
   clearTimeout(timer);
   if(!api.ready||!user||!pending||blocked||busy)return false;
   if(!navigator.onLine){state('Offline · changes saved on device','#fbbf24');return false;}
   busy=true;const owner=user.id,run=generation,base=revision,snapshot=JSON.parse(JSON.stringify(pending));
   state('Syncing…','#60a5fa');
   try{
     const result=base===null
       ? await client.from('user_finances').insert({user_id:owner,data:snapshot,revision:1}).select('revision').single()
       : await client.from('user_finances').update({data:snapshot,revision:base+1}).eq('user_id',owner).eq('revision',base).select('revision').maybeSingle();
     if(run!==generation)return false;
     if(result.error){if(['23505','40001'].includes(result.error.code)){conflict();return false;}throw result.error;}
     if(!result.data){conflict();return false;}
     revision=result.data.revision;lastSaved=JSON.stringify(snapshot);
     if(JSON.stringify(pending)===lastSaved){pending=null;clearDraft();saved();}
     else{keepDraft();timer=setTimeout(flush,0);}
     return true;
   }catch(e){if(run===generation)state('Sync failed · draft retained; retry online','#f87171');return false;}
   finally{busy=false;}
 }
 api.scheduleSave=function(snapshot){
   if(!api.ready||!user)return;
   const serialized=JSON.stringify(snapshot);
   if(serialized===lastSaved&&!pending)return;
   if(!['debts','budget','bills'].some(k=>snapshot[k]?.length)&&lastSaved&&['debts','budget','bills'].some(k=>JSON.parse(lastSaved)[k]?.length)){state('Empty save blocked — cloud protected','#fbbf24');return;}
   pending=JSON.parse(serialized);keepDraft();clearTimeout(timer);
   if(blocked){conflict();return;}
   state('Changes pending','#fbbf24');timer=setTimeout(flush,500);
 };
 const retry=document.createElement('button');retry.type='button';retry.textContent='Sync / resolve';account.insertBefore(retry,$('cp-signout'));
 retry.onclick=async()=>{if(blocked){if(!confirm('Download your unsynced draft, then load the latest cloud data? Your draft will not overwrite the cloud.'))return;const blob=new Blob([JSON.stringify(pending,null,2)],{type:'application/json'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='clearpath-unsynced-draft.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);clearDraft();pending=null;blocked=false;await refreshCloud();}else if(pending){await flush();}else await refreshCloud();};

 // Backup center uses the same authenticated client and revision guard as cloud sync.
 const backups=document.createElement('button');backups.type='button';backups.textContent='Backups';account.insertBefore(backups,$('cp-signout'));account.style.flexWrap='wrap';
 const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','Backup and Restore Center');dialog.style.cssText='width:min(94vw,560px);max-height:85dvh;overflow:auto;border:1px solid #36385c;border-radius:20px;background:#20213b;color:#f2f1ff;padding:20px;margin:auto;box-shadow:0 20px 70px #0008';
 document.body.append(dialog);
 const css=document.createElement('style');css.textContent='dialog::backdrop{background:#08091acc} .cp-backup-btn{border:1px solid #36385c;border-radius:10px;background:#303254;color:#fff;padding:10px 12px;cursor:pointer;font:inherit} .cp-backup-btn:disabled{opacity:.45;cursor:default}';document.head.append(css);
 function node(tag,value,parent){const el=document.createElement(tag);if(value!=null)el.textContent=value;if(parent)parent.append(el);return el;}
 function action(label,parent,fn){const b=node('button',label,parent);b.type='button';b.className='cp-backup-btn';b.onclick=fn;return b;}
 function downloadVersion(row){const blob=new Blob([JSON.stringify({format:'clearpath-backup-v1',revision:row.revision,saved_at:row.saved_at,data:row.data},null,2)],{type:'application/json'});const u=URL.createObjectURL(blob);const link=document.createElement('a');link.href=u;link.download='clearpath-version-'+row.revision+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}
 const head=node('div',null,dialog);head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px';node('h2','Backup & Restore',head);action('Close',head,()=>dialog.close());
 const info=node('p','Every successful cloud save creates a recoverable version. Restoring creates a new version, leaving previous backups intact.',dialog);info.style.cssText='color:#b1b0ce;font-size:13px;margin:12px 0';
 const feedback=node('p','',dialog);feedback.setAttribute('role','status');feedback.style.color='#fbbf24';
 const list=node('div',null,dialog);const more=action('Load older versions',dialog,()=>loadVersions(false));more.hidden=true;
 let page=0,viewRun=0,loading=false;
 const money=n=>Number(n||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
 function isDebt(d){return d.kind!=='recurring';}
 function renderVersion(row,owner,run){
   const card=node('section',null,list);card.style.cssText='border:1px solid #36385c;border-radius:14px;padding:14px;margin:10px 0;background:#181a32';
   node('h3','Version '+row.revision+(row.revision===revision?' · Current':''),card);
   const date=node('p',new Date(row.saved_at).toLocaleString(),card);date.style.cssText='font-size:12px;color:#a09fc0;margin:6px 0';
   const d=row.data||{},debts=(d.debts||[]).filter(isDebt),budget=d.budget||[],bills=d.bills||[];
   node('p',money(debts.reduce((sum,item)=>sum+(Number(item.amount)||0),0))+' debt · '+debts.length+' debts · '+budget.length+' budget entries · '+bills.length+' bills',card);
   const detail=node('details',null,card);detail.style.margin='10px 0';node('summary','Preview records',detail);
   for(const [label,items] of [['Debts and recurring expenses',d.debts||[]],['Budget',budget],['Bills',bills]]){node('h4',label,detail);if(!items.length)node('p','No entries',detail);for(const item of items){node('p',String(item.title||'Untitled')+' · '+money(item.amount)+(item.apr!==undefined&&item.apr!==''?' · '+item.apr+'% APR':''),detail);}}
   const actions=node('div',null,card);actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
   action('Export JSON',actions,()=>{if(user?.id===owner&&run===viewRun)downloadVersion(row);});
   const restore=action('Restore version',actions,async()=>{
     if(user?.id!==owner||run!==viewRun||!api.ready)return;
     if(pending||busy||blocked){feedback.textContent='Resolve pending cloud changes before restoring.';return;}
     if(!confirm('Restore version '+row.revision+'? Your current cloud version will remain in history.'))return;
     // Retain the revision from the preview; the compare-and-swap rejects intervening changes.
     const base=revision,gen=generation;busy=true;restore.disabled=true;feedback.textContent='Restoring…';
     try{
       const result=await client.from('user_finances').update({data:row.data,revision:base+1}).eq('user_id',owner).eq('revision',base).select('revision').maybeSingle();
       if(gen!==generation||user?.id!==owner)return;
       if(result.error)throw result.error;
       if(!result.data){feedback.textContent='Cloud changed on another device. Reopen Backups and try again.';return;}
       revision=result.data.revision;api.ready=false;try{apply(row.data);lastSaved=JSON.stringify(localSnapshot());}finally{api.ready=true;}saved();await loadVersions(true);feedback.textContent='Restored as version '+revision+'. Previous backups preserved.';
     }catch(e){feedback.textContent='Restore could not be completed: '+e.message;}
     finally{busy=false;restore.disabled=false;}
   });restore.disabled=row.revision===revision;
 }
 async function loadVersions(reset){
   if(!user||!api.ready||loading)return;
   if(reset){page=0;list.replaceChildren();viewRun++;more.hidden=true;}
   const run=viewRun,owner=user.id;loading=true;feedback.textContent='Loading backups…';more.disabled=true;
   try{const {data,error}=await client.from('clearpath_versions').select('revision,saved_at,data').eq('user_id',owner).order('revision',{ascending:false}).range(page*20,page*20+19);
     if(run!==viewRun||owner!==user?.id||!dialog.open)return;
     if(error)throw error;
     for(const row of data||[])renderVersion(row,owner,run);
     feedback.textContent=page===0&&!data?.length?'No cloud backups yet. Save a change to create your first version.':'';
     page++;more.hidden=(data||[]).length<20;
   }catch(e){feedback.textContent='Could not load backups: '+e.message;more.hidden=false;}
   finally{loading=false;more.disabled=false;}
 }
 backups.onclick=()=>{if(!api.ready||!user)return;if(!dialog.open)dialog.showModal();loadVersions(true);};
 dialog.addEventListener('close',()=>{viewRun++;list.replaceChildren();feedback.textContent='';});

 // Compact account control: retain existing action handlers by moving the buttons.
 const profile=document.createElement('dialog');profile.className='cp-profile-dialog';profile.setAttribute('aria-label','Your account');document.body.append(profile);
 const profileHead=node('div',null,profile);profileHead.className='cp-profile-head';node('h2','Your account',profileHead);action('Close',profileHead,()=>profile.close());
 const email=$('cp-user-email');email.classList.add('cp-profile-email');profile.append(email);
 const profileActions=node('div',null,profile);profileActions.className='cp-profile-actions';
 retry.textContent='Cloud synchronization';backups.textContent='Backup & Restore';profileActions.append(retry,backups,$('cp-signout'));
 const profileButton=document.createElement('button');profileButton.type='button';profileButton.className='cp-profile-button';profileButton.setAttribute('aria-label','Open account menu');profileButton.setAttribute('aria-haspopup','dialog');profileButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg>';account.append(profileButton);
 profileButton.onclick=()=>{if(api.ready&&user&&!profile.open)profile.showModal();};
 const oldBackupClick=backups.onclick;backups.onclick=()=>{profile.close();oldBackupClick();};
 const oldRetryClick=retry.onclick;retry.onclick=()=>{profile.close();oldRetryClick();};
 // Place account control in the header without changing authentication.
 const header=document.querySelector('.header');if(header){header.append(account);header.style.position='relative';header.style.paddingRight='0';account.style.marginTop='8px';}
 window.addEventListener('online',()=>{if(pending)flush();else refreshCloud();});
 window.addEventListener('offline',()=>state('Offline','#fbbf24'));
 window.addEventListener('focus',()=>{if(pending&&!blocked)flush();else refreshCloud();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(pending&&!blocked)flush();else refreshCloud();}});
 setInterval(()=>{if(!document.hidden){if(pending&&!blocked)flush();else refreshCloud();}},30000);
 $('cp-auth-form').addEventListener('submit',async e=>{
   e.preventDefault();message('Signing in...');
   const {error}=await client.auth.signInWithPassword({email:$('cp-email').value.trim(),password:$('cp-password').value});
   if(error)message(error.message);
 });
 $('cp-signup').addEventListener('click',async()=>{
   message('Creating account...');
   const {error,data}=await client.auth.signUp({email:$('cp-email').value.trim(),password:$('cp-password').value});
   message(error?error.message:(data.session?'Account created.':'Check your email to confirm your account.'));
 });
 $('cp-reset').addEventListener('click',async()=>{
   const email=$('cp-email').value.trim();if(!email){message('Enter your email first.');return;}
   const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
   message(error?error.message:'Check your email for password reset instructions.');
 });
 $('cp-signout').addEventListener('click',async()=>{
   if(busy){alert('Sync in progress. Try again shortly.');return;}
   if(pending){await flush();if(pending){alert('Unsynced changes remain. Resolve the sync status before signing out.');return;}}
   api.ready=false;clearTimeout(timer);await client.auth.signOut({scope:'local'});
   for(const k of ['debts','budget','bills'])localStorage.removeItem('clearpath_'+k);
   location.reload();
 });
 client.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>enter(session),0);});
 client.auth.getSession().then(({data})=>enter(data.session)).catch(e=>message(e.message));
})();