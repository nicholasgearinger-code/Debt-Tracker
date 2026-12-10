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
 function state(label,color='#94a3b8'){sync.textContent=label;sync.style.color=color;}
 function saved(){state('Cloud saved · '+new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}),'#10b981');}
 function draftKey(){return 'clearpath_pending_'+user.id;}
 function keepDraft(){try{localStorage.setItem(draftKey(),JSON.stringify({revision,data:pending}));return true;}catch(e){state('Local backup failed — keep this page open','#f87171');return false;}}
 function clearDraft(){try{localStorage.removeItem(draftKey());}catch(e){}}
 function conflict(){blocked=true;state('Conflict — newer cloud data; local draft retained','#fbbf24');}
 async function refreshCloud(){if(!api.ready||!user||pending||busy||blocked)return;const run=generation;try{const {data,error}=await client.from('user_finances').select('data,revision').eq('user_id',user.id).maybeSingle();if(error||run!==generation||pending||busy)return;if(data&&data.revision!==revision){api.ready=false;revision=data.revision;apply(data.data);lastSaved=JSON.stringify(localSnapshot());api.ready=true;state('Updated from cloud','#10b981');}}catch(e){}}
 function message(s){status.textContent=s;}
 function localSnapshot(){return {debts:JSON.parse(localStorage.getItem('clearpath_debts')||'[]'),budget:JSON.parse(localStorage.getItem('clearpath_budget')||'[]'),bills:JSON.parse(localStorage.getItem('clearpath_bills')||'[]')};}
 function apply(d){const data={debts:Array.isArray(d?.debts)?d.debts:[],budget:Array.isArray(d?.budget)?d.budget:[],bills:Array.isArray(d?.bills)?d.bills:[]};for(const k of ['debts','budget','bills'])localStorage.setItem('clearpath_'+k,JSON.stringify(data[k]));window.ClearPathBoot(data);}
 async function enter(session){
   if(api.ready && user?.id===session?.user?.id)return;
   const run=++generation; api.ready=false;user=session?.user||null;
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
     api.ready=true;state('Cloud connected','#10b981');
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