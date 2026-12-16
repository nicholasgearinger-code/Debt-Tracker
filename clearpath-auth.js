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
   const run=++generation; api.ready=false;if(dialog.open)dialog.close();if(profile.open)profile.close();if(apps.open)apps.close();if(goalEditor.open)goalEditor.close();goalRequest++;goalRows=[];goalOwner=null;goalList.replaceChildren();totalSaved.textContent='—';totalNote.textContent='Sign in to view goals';totalFill.style.width='0%';budgetNote.textContent='';user=session?.user||null;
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

 // Connected Apps — local calendar export; no external account credentials.
 function cpCalendarEscape(v){return String(v??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');}
 function cpCalendarFold(line){let out='',part='',bytes=0;for(const c of line){const p=c.codePointAt(0),n=p<128?1:p<2048?2:p<65536?3:4;if(bytes+n>75){out+=part+'\r\n';part=' ';bytes=1;}part+=c;bytes+=n;}return out+part;}
 function cpBuildCalendar(source,o){
   const start=new Date(o.start);start.setHours(0,0,0,0);const end=new Date(start.getFullYear(),start.getMonth(),start.getDate()+o.days);
   const stamp=new Date().toISOString().replace(/[-:]|\.\d{3}/g,'');
   const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//ClearPath//Bill Reminders//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:ClearPath Bills'];
   const key=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('');
   const hash=v=>{let h=2166136261;for(const c of v){h^=c.codePointAt(0);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};
   let count=0;
   for(let day=new Date(start);day<end;day.setDate(day.getDate()+1))source.forEach((b,i)=>{
     if(!window.cpBillDueOn(b,day)||(!o.includePaid&&window.cpBillPaid(b,day)))return;
     const next=new Date(day.getFullYear(),day.getMonth(),day.getDate()+1);
     const id=hash(JSON.stringify([o.owner,b.id??i,b.title,b.frequency,b.day,b.dueDate]));
     lines.push('BEGIN:VEVENT','UID:clearpath-'+id+'-'+key(day)+'@clearpath.local','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+key(day),'DTEND;VALUE=DATE:'+key(next),'SUMMARY:'+cpCalendarEscape(o.hideNames?'Bill payment':b.title||'Bill payment'));
     if(o.includeAmounts)lines.push('DESCRIPTION:'+cpCalendarEscape('Scheduled amount: '+money(Math.abs(Number(b.amount)||0))));
     if(o.alarm)lines.push('BEGIN:VALARM','TRIGGER:-P1D','ACTION:DISPLAY','DESCRIPTION:Upcoming bill payment','END:VALARM');
     lines.push('END:VEVENT');count++;
   });
   lines.push('END:VCALENDAR');return {count,content:lines.map(cpCalendarFold).join('\r\n')+'\r\n'};
 }
 const apps=document.createElement('dialog');apps.className='cp-profile-dialog';apps.setAttribute('aria-label','Connected Apps');document.body.append(apps);
 const appsHead=node('div',null,apps);appsHead.className='cp-profile-head';node('h2','Connected Apps',appsHead);action('Close',appsHead,()=>apps.close());
 node('p','Bring your finances together. Exports are generated on your device.',apps).style.cssText='font-size:.83rem;color:#b1b0ce;line-height:1.5;margin-bottom:14px';
 const appsStatus=node('p','',apps);appsStatus.setAttribute('role','status');appsStatus.style.cssText='color:#a5b4fc;font-size:.8rem;line-height:1.5';
 function appCard(name,description,availability){const card=node('section',null,apps);card.style.cssText='background:#181a32;border:1px solid #36385c;border-radius:14px;padding:14px;margin:10px 0;display:grid;gap:9px';node('h3',name,card).style.fontSize='1rem';node('p',description,card).style.cssText='color:#b1b0ce;font-size:.78rem;line-height:1.5';node('small',availability,card).style.cssText='color:#a5b4fc;font-weight:650';return card;}
 const calendarCard=appCard('Apple Calendar / Google Calendar','Export scheduled bill dates, including repeating bills and shorter-month adjustments.','Calendar export available');
 const controls=node('div',null,calendarCard);controls.style.cssText='display:grid;gap:10px';
 const rangeLabel=node('label','Export period',controls);rangeLabel.style.fontSize='.8rem';const range=node('select',null,rangeLabel);range.style.cssText='display:block;width:100%;padding:10px;margin-top:6px;border-radius:10px';
 for(const [v,label] of [[30,'Next 30 days'],[90,'Next 90 days'],[365,'Next 365 days']]){const opt=node('option',label,range);opt.value=v;}range.value='90';
 function option(label,checked){const row=node('label',null,controls);row.style.cssText='display:flex;align-items:center;gap:9px;font-size:.8rem';const input=node('input',null,row);input.type='checkbox';input.checked=checked;node('span',label,row);return input;}
 const hideNames=option('Hide bill names for privacy',true),amounts=option('Include payment amounts',false),includePaid=option('Include already-paid bills',false),alarm=option('Add reminder one day before',true);
 const preview=node('p','',calendarCard);preview.style.cssText='font-size:.8rem;color:#b1b0ce';
 function buildExport(){return cpBuildCalendar(localSnapshot().bills,{start:new Date(),days:Number(range.value),hideNames:hideNames.checked,includeAmounts:amounts.checked,includePaid:includePaid.checked,alarm:alarm.checked,owner:user.id});}
 function updateExport(){if(!user||!api.ready)return;try{const result=buildExport();preview.textContent=result.count+' scheduled payment events in this period.';exportButton.disabled=!result.count;}catch(e){preview.textContent='Unable to read your schedule.';exportButton.disabled=true;}}
 const exportButton=action('Export calendar (.ics)',calendarCard,()=>{if(!user||!api.ready||!apps.open)return;try{const result=buildExport();if(!result.count)return;const blob=new Blob([result.content],{type:'text/calendar;charset=utf-8'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='clearpath-bills.ics';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);appsStatus.textContent='Calendar file prepared. Import it into your calendar app. This is a snapshot, not a live connection.';}catch(e){appsStatus.textContent='Export failed: '+e.message;}});
 controls.addEventListener('change',updateExport);
 node('p','Use a separate calendar to avoid duplicate reminders when importing again. Calendar files may contain private information depending on your options.',calendarCard).style.cssText='font-size:.72rem;color:#b1b0ce;line-height:1.5';
 for(const [name,description,availability] of [['Bank accounts & credit cards','Plaid authorization is required before importing supported balances.','Setup required · not connected'],['Google Calendar live sync','Automatic updates require Google OAuth and a private backend.','Planned · not connected'],['Apple Shortcuts','Quick actions require a secured API.','Planned · not connected'],['Google Sheets','Report synchronization requires Google authorization.','Planned · not connected']])appCard(name,description,availability);
 const appsButton=document.createElement('button');appsButton.type='button';appsButton.textContent='Connected Apps';profileActions.insertBefore(appsButton,$('cp-signout'));
 appsButton.onclick=()=>{if(!user||!api.ready)return;profile.close();appsStatus.textContent='';apps.showModal();updateExport();};


 // Goals are stored separately so older cached debt-tracker clients cannot overwrite them.
 const goalsTab=node('div',null,document.querySelector('.dashboard-container'));goalsTab.id='tab-goals';goalsTab.className='tab-content';
 const goalsNav=document.createElement('button');goalsNav.type='button';goalsNav.className='btn';goalsNav.setAttribute('aria-label','Goals');goalsNav.innerHTML='<span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg></span><span>Goals</span>';document.querySelector('.nav-buttons').append(goalsNav);
 goalsNav.onclick=()=>{switchTab('goals',goalsNav);loadGoals();};
 const gh=node('section',null,goalsTab);gh.className='cp-goals-hero card';
 node('div','YOUR FUTURE',gh).className='cp-overline';node('h2','Life goals',gh);node('p','Build a future beyond paying off debt.',gh).className='cp-muted';
 const totalSaved=node('strong','—',gh);totalSaved.className='cp-goals-total';
 const totalNote=node('p','Loading goals…',gh);totalNote.className='cp-muted';
 const totalTrack=node('div',null,gh);totalTrack.className='cp-goals-track';const totalFill=node('div',null,totalTrack);
 const goalStatus=node('p','',goalsTab);goalStatus.setAttribute('role','status');goalStatus.className='cp-muted';
 const goalActions=node('div',null,goalsTab);goalActions.className='cp-goals-actions';
 const addGoal=action('+ New goal',goalActions,()=>editGoal());const refreshGoals=action('Refresh',goalActions,()=>loadGoals());
 const budgetNote=node('p','',goalsTab);budgetNote.className='cp-goals-budget';
 const goalList=node('div',null,goalsTab);goalList.className='cp-goals-list';
 const categories=[['apartment','Apartment','⌂'],['house','House down payment','⌂'],['car','Car','▱'],['vacation','Vacation','✈'],['emergency','Emergency fund','◇'],['other','Other goal','◎']];
 let goalRows=[],goalOwner=null,goalRequest=0,goalBusy=false;
 const goalEditor=document.createElement('dialog');goalEditor.className='cp-profile-dialog';goalEditor.setAttribute('aria-label','Edit savings goal');document.body.append(goalEditor);
 const geHead=node('div',null,goalEditor);geHead.className='cp-profile-head';const geTitle=node('h2','New goal',geHead);action('Close',geHead,()=>goalEditor.close());
 const form=node('form',null,goalEditor);form.className='cp-goal-form';
 function field(label,type){const l=node('label',label,form),f=node('input',null,l);f.type=type;return f;}
 const categoryLabel=node('label','Goal type',form),category=node('select',null,categoryLabel);
 for(const [v,label] of categories){const o=node('option',label,category);o.value=v;}
 const title=field('Goal name','text');title.required=true;title.maxLength=100;
 const target=field('Target amount ($)','number'),savedAmount=field('Already saved ($)','number'),monthly=field('Planned monthly contribution ($)','number'),deadline=field('Target date (optional)','date');
 for(const f of [target,savedAmount,monthly]){f.required=true;f.step='.01';f.min='0';f.max='999999999999.99';f.inputMode='decimal';}target.min='.01';
 node('p','Enter actual savings earmarked for this goal, not your monthly budget allocation. Do not count the same money in multiple goals.',form).className='cp-muted';
 const editorStatus=node('p','',form);editorStatus.setAttribute('role','status');editorStatus.className='cp-muted';
 const saveGoal=node('button','Save goal',form);saveGoal.type='submit';saveGoal.className='btn-add';
 const deleteGoal=action('Delete goal',form,()=>removeGoal());deleteGoal.type='button';
 let editing=null,editingOwner=null;
 category.onchange=()=>{if(!editing)title.value=categories.find(c=>c[0]===category.value)[1];};
 function editGoal(row=null,preset='apartment'){
   if(!api.ready||!user||goalBusy)return;
   editing=row;editingOwner=user.id;geTitle.textContent=row?'Edit goal':'New goal';category.value=row?.category||preset;title.value=row?.title||categories.find(c=>c[0]===category.value)[1];target.value=row?.target??'';savedAmount.value=row?.saved??0;monthly.value=row?.monthly??0;deadline.value=row?.deadline??'';editorStatus.textContent='';deleteGoal.hidden=!row;goalEditor.showModal();
 }
 function calculateGoal(row,now=new Date()){
   const target=Number(row.target),saved=Number(row.saved),monthly=Number(row.monthly),remaining=Math.max(0,target-saved);
   const months=remaining===0?0:monthly>0?Math.ceil((remaining-.000001)/monthly):null;
   let needed=null,deadlineMonths=null;
   if(row.deadline){const d=new Date(row.deadline+'T00:00:00'),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());deadlineMonths=Math.max(0,(d.getFullYear()-today.getFullYear())*12+d.getMonth()-today.getMonth()-(d.getDate()<today.getDate()?1:0));needed=remaining===0?0:deadlineMonths>0?remaining/deadlineMonths:null;}
   return {remaining,months,needed,deadlineMonths,pct:Math.min(100,saved/target*100)};
 }
 function renderGoals(){
   goalList.replaceChildren();
   const t=goalRows.reduce((n,g)=>n+Number(g.target),0),sv=goalRows.reduce((n,g)=>n+Number(g.saved),0),planned=goalRows.reduce((n,g)=>n+(Number(g.saved)<Number(g.target)?Number(g.monthly):0),0),covered=goalRows.reduce((n,g)=>n+Math.min(Number(g.saved),Number(g.target)),0);
   totalSaved.textContent=money(sv);totalNote.textContent=goalRows.length?money(t)+' combined targets · '+goalRows.filter(g=>Number(g.saved)>=Number(g.target)).length+' of '+goalRows.length+' achieved':'Create a goal to begin tracking your progress.';totalFill.style.width=(t?covered/t*100:0)+'%';
   const snap=localSnapshot(),surplus=snap.budget.reduce((n,b)=>n+(Number(b.amount)||0),0)-(typeof window.cpRecurringSummary==='function'?window.cpRecurringSummary().extra:0);
   budgetNote.textContent='Planned contributions: '+money(planned)+'/mo · recorded budget surplus: '+money(surplus)+'/mo. '+(planned>Math.max(0,surplus)?'Review contributions against your budget, including amounts already allocated to savings.':'Contributions are plans, not automatic transfers. Check unrecorded costs before committing.');
   if(!goalRows.length){const empty=node('section',null,goalList);empty.className='card';node('h3','Choose a starting goal',empty);node('p','Set your own target, current savings and monthly contribution.',empty).className='cp-muted';for(const [v,label] of categories){
      const styles={apartment:['#fce8ef','#963c62','#f2c5d7','<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18ZM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2m12-14h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2M10 6h4m-4 4h4m-4 4h4m-4 4h4"/>'],house:['#e9f4ed','#386b4d','#cce5d5','<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-8h6v8"/>'],car:['#eaf4ff','#2e6ea6','#cfe3f8','<path d="m5 17-2-2v-4l2-2 2-5h10l2 5 2 2v4l-2 2H5ZM5 9h14M5 17v2m14-2v2M7 13h2m6 0h2"/>'],vacation:['#ffece0','#984a23','#f6d2ba','<path d="M12 2a2 2 0 0 1 2 2v5l7 5v2l-7-2v5l2 2v1l-4-1-4 1v-1l2-2v-5l-7 2v-2l7-5V4a2 2 0 0 1 2-2Z"/>'],emergency:['#fff4dd','#846000','#f2d999','<path d="M20 13c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6l8-4 8 4zM12 8v8m-4-4h8"/>'],other:['#f1ecff','#65529f','#ddd2ff','<path d="M9.9 3.2a1 1 0 0 1 1.9 0l1.5 4.5a2 2 0 0 0 1.2 1.2l4.5 1.5a1 1 0 0 1 0 1.9l-4.5 1.5a2 2 0 0 0-1.2 1.2l-1.5 4.5a1 1 0 0 1-1.9 0L8.4 15a2 2 0 0 0-1.2-1.2l-4.5-1.5a1 1 0 0 1 0-1.9l4.5-1.5a2 2 0 0 0 1.2-1.2zM19 2v4m-2-2h4m-1 12v4m-2-2h4"/>']};
      const [bg,ink,border,svg]=styles[v]||styles.other;
      const b=action('',empty,()=>editGoal(null,v));b.className='cp-goal-preset';
      b.style.setProperty('--goal-bg',bg);b.style.setProperty('--goal-ink',ink);b.style.setProperty('--goal-border',border);
      const icon=node('span',null,b);icon.className='cp-goal-preset-icon';icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+svg+'</svg>';
      node('span',label,b).className='cp-goal-preset-label';
      const arrow=node('span','›',b);arrow.className='cp-goal-preset-arrow';arrow.setAttribute('aria-hidden','true');
    }return;}
   for(const g of goalRows){
     const c=calculateGoal(g),cat=categories.find(x=>x[0]===g.category)||categories[5];
     const card=node('article',null,goalList);card.className='cp-goal-card card';card.dataset.category=g.category;
     const top=node('div',null,card);top.className='cp-goal-top';node('span',cat[2],top).className='cp-goal-icon';const name=node('div',null,top);node('h3',g.title,name);node('small',cat[1],name).className='cp-muted';action('Edit',top,()=>editGoal(g));
     const progress=node('div',null,card);progress.className='cp-goal-progress-line';
     const copy=node('div',null,progress);copy.className='cp-goal-progress-copy';
     node('strong',money(g.saved),copy).className='cp-goal-balance';
     node('p','of '+money(g.target)+' saved',copy).className='cp-muted';
     const svgNS='http://www.w3.org/2000/svg';
     const ring=document.createElementNS(svgNS,'svg');ring.setAttribute('viewBox','0 0 100 100');ring.setAttribute('class','cp-goal-ring');ring.setAttribute('role','img');ring.setAttribute('aria-label',c.pct.toFixed(1)+'% of savings goal completed');
     function circle(stroke){const el=document.createElementNS(svgNS,'circle');for(const [k,v] of Object.entries({cx:'50',cy:'50',r:'39',fill:'none',stroke,'stroke-width':'7'}))el.setAttribute(k,v);ring.appendChild(el);return el;}
     circle('#101125').setAttribute('opacity','.65');
     const arc=circle('currentColor');arc.setAttribute('stroke-linecap','round');arc.setAttribute('transform','rotate(-90 50 50)');arc.setAttribute('stroke-dasharray',String(2*Math.PI*39*Math.min(100,Math.max(0,c.pct))/100)+' '+String(2*Math.PI*39));if(c.pct===0)arc.setAttribute('opacity','0');
     const percent=document.createElementNS(svgNS,'text');for(const [k,v] of Object.entries({x:'50',y:'55','text-anchor':'middle',fill:'#f2f1ff','font-size':'17','font-weight':'650'}))percent.setAttribute(k,v);percent.textContent=Math.round(c.pct)+'%';ring.appendChild(percent);progress.appendChild(ring);
     const metrics=node('div',null,card);metrics.className='cp-goal-metrics';
     for(const [label,value] of [['Remaining',money(c.remaining)],['Monthly plan',money(g.monthly)],['Est. time',c.remaining===0?'Achieved':c.months===null?'Set contribution':c.months>1200?'Over 100 years':c.months+' mo']]){const m=node('div',null,metrics);node('small',label,m);node('strong',value,m);}
     if(g.deadline)node('p','Target: '+g.deadline+' · '+(c.remaining===0?'Achieved':c.needed===null?'Remaining amount needed by deadline':money(Math.ceil(c.needed*100)/100)+'/mo needed'),card).className='cp-muted';
     const update=action('Update saved amount',card,()=>{editGoal(g);if(goalEditor.open)savedAmount.focus();});update.className='cp-goal-update';
   }
 }
 async function loadGoals(){
   if(!api.ready||!user){goalStatus.textContent='Sign in to access your private goals.';return;}
   const owner=user.id,run=++goalRequest;if(goalOwner!==owner){goalRows=[];goalList.replaceChildren();totalSaved.textContent='—';totalNote.textContent='Loading goals…';totalFill.style.width='0%';budgetNote.textContent='';goalOwner=owner;}
   goalStatus.textContent='Loading goals…';addGoal.disabled=true;
   try{const {data,error}=await client.from('clearpath_goals').select('*').eq('user_id',owner).order('created_at');if(run!==goalRequest||user?.id!==owner||!api.ready)return;if(error)throw error;goalRows=data||[];renderGoals();goalStatus.textContent='Cloud goals up to date';}
   catch(e){if(run===goalRequest)goalStatus.textContent='Could not load goals. Use Refresh to retry.';}
   finally{if(run===goalRequest)addGoal.disabled=false;}
 }
 form.onsubmit=async e=>{
   e.preventDefault();if(goalBusy||!api.ready||!user||editingOwner!==user.id||!form.reportValidity())return;
   const owner=user.id,row=editing,payload={title:title.value.trim(),category:category.value,target:Number(target.value),saved:Number(savedAmount.value),monthly:Number(monthly.value),deadline:deadline.value||null};
   if(!payload.title||payload.target<=0)return;
   goalBusy=true;saveGoal.disabled=true;deleteGoal.disabled=true;editorStatus.textContent='Saving…';
   try{const result=row?await client.from('clearpath_goals').update({...payload,revision:row.revision+1}).eq('user_id',owner).eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle():await client.from('clearpath_goals').insert({...payload,user_id:owner}).select('id').single();
   if(user?.id!==owner)return;if(result.error)throw result.error;if(!result.data){editorStatus.textContent='Goal changed on another device. Close, refresh and try again.';return;}goalEditor.close();await loadGoals();}
   catch(e){editorStatus.textContent='Save failed. Your entries are still here; retry when connected.';}finally{goalBusy=false;saveGoal.disabled=false;deleteGoal.disabled=false;}
 };
 async function removeGoal(){if(goalBusy||!editing||!api.ready||editingOwner!==user?.id||!confirm('Delete this savings goal?'))return;const owner=user.id,row=editing;goalBusy=true;saveGoal.disabled=true;deleteGoal.disabled=true;try{const {data,error}=await client.from('clearpath_goals').delete().eq('user_id',owner).eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle();if(user?.id!==owner)return;if(error||!data)throw Error('Conflict');goalEditor.close();await loadGoals();}catch(e){editorStatus.textContent='Could not delete. Refresh goals and try again.';}finally{goalBusy=false;saveGoal.disabled=false;deleteGoal.disabled=false;}}
 const presetCSS=node('style',null,document.head);presetCSS.textContent=`
#tab-goals .cp-goals-list .card button.cp-goal-preset{background:var(--goal-bg,#eef2f6)!important;color:var(--goal-ink,#526779)!important;border:1px solid var(--goal-border,#d7e0e8)!important;gap:12px!important;min-height:64px!important;padding:10px 14px!important;box-shadow:none!important}
#tab-goals .cp-goal-preset-icon{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border-radius:10px;background:#ffffffa6;color:var(--goal-ink)}
#tab-goals .cp-goal-preset-label{flex:1;min-width:0;color:var(--goal-ink)!important}
#tab-goals .cp-goal-preset-arrow{font-size:1.4rem;color:var(--goal-ink)!important;opacity:.7}
`;const goalCSS=node('style',null,document.head);goalCSS.textContent='.nav-buttons .btn{min-width:0;flex:1 1 0;padding-left:3px;padding-right:3px}.nav-buttons .btn span:last-child{font-size:clamp(.62rem,2.6vw,.8rem)}.cp-goals-hero{display:grid;gap:10px;background:linear-gradient(135deg,#383b68,#20213b)!important;border:1px solid #505581!important;border-radius:24px!important;padding:20px!important}.cp-goals-total,.cp-goal-balance{font-size:clamp(1.7rem,7vw,2.5rem);color:#f2f1ff;letter-spacing:-.04em;font-variant-numeric:tabular-nums}.cp-goals-track{height:8px;border-radius:10px;background:#101125;overflow:hidden}.cp-goals-track>div{height:100%;background:#a5b4fc;border-radius:10px}.cp-goals-actions{display:flex;gap:8px;margin:12px 0}.cp-goals-actions button:first-child{flex:1}.cp-goals-budget{font-size:.78rem;color:#b1b0ce;line-height:1.5;padding:12px;border:1px solid #36385c;border-radius:13px;margin-bottom:12px}.cp-goals-list{display:grid;gap:12px}.cp-goal-card{display:grid;gap:9px;border-radius:20px!important;padding:16px!important}.cp-goal-top{display:flex;align-items:center;gap:9px}.cp-goal-top>div{flex:1;min-width:0;overflow-wrap:anywhere}.cp-goal-top h3{font-size:1rem}.cp-goal-icon{display:grid;place-items:center;width:38px;height:38px;background:#303254;border-radius:11px;color:#a5b4fc;font-size:1.25rem}.cp-goal-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.cp-goal-metrics small{display:block;color:#b1b0ce;font-size:.68rem}.cp-goal-metrics strong{display:block;font-size:.82rem;margin-top:5px;overflow-wrap:anywhere}.cp-goal-update,.cp-goal-preset{width:100%;margin-top:5px}.cp-goal-form{display:grid;gap:11px}.cp-goal-form label{display:grid;gap:5px;font-size:.8rem;color:#b1b0ce}.cp-goal-form input,.cp-goal-form select{width:100%;min-width:0;padding:10px;background:#181a32;color:#f2f1ff;border:1px solid #505581;border-radius:9px}.cp-goal-form button{min-height:42px}@media(min-width:800px){.cp-goals-list{grid-template-columns:repeat(2,minmax(0,1fr))}}';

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