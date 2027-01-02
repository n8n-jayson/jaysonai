/* Mahal account pilot. Private cloud snapshot controls; local/offline state is never changed. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MahalAccount=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyName='mahal.account.session.v1';
function assertId(x){if(typeof x!=='string'||!UUID.test(x))throw Error('Invalid account identifier.');return x;}
function assertRole(x){if(!['editor','viewer'].includes(x))throw Error('Choose editor or viewer.');return x;}
function assertCoRole(x){if(!['owner','editor','viewer'].includes(x))throw Error('Choose owner, editor or viewer.');return x;}
function ownerId(h){return h&&typeof h.owner_id==='string'&&UUID.test(h.owner_id)?h.owner_id:null;}
function primaryOwner(role,id,primary){return role==='owner'&&typeof id==='string'&&UUID.test(id)&&typeof primary==='string'&&UUID.test(primary)&&id===primary;}
function roleLabel(role,id,primary){if(role!=='owner')return role;if(!primary||typeof primary!=='string'||!UUID.test(primary))return 'Owner (primary status unverified)';return primaryOwner(role,id,primary)?'Primary owner':'Co-owner';}
function ownerActions(actor,primary,members,target){if(actor?.role!=='owner'||!target||target.user_id===actor.id)return {ordinary:false,promote:false,manageCo:false};const verified=typeof primary==='string'&&UUID.test(primary),isPrimary=verified&&primaryOwner(actor.role,actor.id,primary),ordinary=['editor','viewer'].includes(target.role),owners=members.filter(m=>m.role==='owner');return {ordinary,promote:ordinary&&isPrimary&&owners.length===1&&owners[0].user_id===primary,manageCo:target.role==='owner'&&isPrimary&&target.user_id!==primary};}
function makeApi({url,publishableKey,redirectTo,storage,fetcher=fetch,validateState}){
  const base=new URL(url);if(base.protocol!=='https:'||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Invalid account service URL.');
  const pub=String(publishableKey||'');if(!pub.startsWith('sb_publishable_')){try{if(JSON.parse(atob(pub.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role!=='anon')throw Error();}catch{throw Error('Only an anon/publishable Supabase key can be used.');}}
  const redirect=new URL(redirectTo);if(redirect.protocol!=='https:'||redirect.search||redirect.hash)throw Error('Invalid account redirect.');
  if(typeof validateState!=='function')throw Error('State validator required.');
  let session=null,refreshing=null;try{const raw=storage?.getItem(keyName);if(raw)session=JSON.parse(raw);}catch{}
  function store(next){session=next;try{if(next)storage?.setItem(keyName,JSON.stringify(next));else storage?.removeItem(keyName);}catch{}}
  function clear(){store(null);}
  function sessionFrom(x){if(typeof x?.access_token!=='string'||typeof x?.refresh_token!=='string'||!Number.isFinite(Number(x.expires_at||x.expires_in)))throw Error('Invalid sign-in response.');return {access_token:x.access_token,refresh_token:x.refresh_token,expires_at:Number(x.expires_at||Math.floor(Date.now()/1000)+Number(x.expires_in))};}
  async function request(path,{method='GET',body,token=null,auth=false}={}){
    const headers={apikey:pub,Accept:'application/json'};if(body!==undefined)headers['Content-Type']='application/json';if(auth)headers.Authorization='Bearer '+(token||pub);
    let res;try{res=await fetcher(base.origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});}catch{throw Error('Account service is offline. Keep working locally.');}
    let data=null;try{data=await res.json();}catch{}
    if(!res.ok){const e=Error(res.status===401?'Your session is no longer valid. Please sign in.':res.status===403?'This action is not permitted.':res.status===429?'Too many requests. Please try later.':(data?.msg||data?.message||data?.error_description||'Account request failed.'));e.status=res.status;throw e;}return data;
  }
  async function token(){
    if(!session)throw Error('Sign in first.');
    if(session.expires_at>Math.floor(Date.now()/1000)+45)return session.access_token;
    if(!refreshing){const current=session;refreshing=(async()=>{try{const next=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:current.refresh_token}});if(session!==current)throw Error('Your session changed. Sign in again.');store(sessionFrom(next));return session.access_token;}catch(e){if(session===current)clear();throw e;}finally{refreshing=null;}})();}
    return refreshing;
  }
  async function authReq(path,opts={}){try{return await request(path,{...opts,token:await token(),auth:true});}catch(e){if(e.status===401)clear();throw e;}}
  async function rpc(name,body){return authReq('/rest/v1/rpc/'+name,{method:'POST',body});}
  async function user(){const u=await authReq('/auth/v1/user');if(!u||!UUID.test(u.id)||!u.email_confirmed_at){clear();throw Error('Verify your email first.');}return u;}
  function checked(x){let value=validateState(JSON.parse(JSON.stringify(x)));if(!value||value.version!==1)throw Error('Invalid Mahal snapshot.');if(new TextEncoder().encode(JSON.stringify(value)).length>2097152)throw Error('Snapshot exceeds the 2 MB pilot limit.');return value;}
  function first(x){return Array.isArray(x)?x[0]:x;}
  function revision(x){let n=Number(x);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid cloud revision.');return n;}
  return Object.freeze({
    hasSession:()=>!!session,
    async signUp(email,password){const data=await request('/auth/v1/signup?redirect_to='+encodeURIComponent(redirect.href),{method:'POST',body:{email,password}});if(data?.access_token)store(sessionFrom(data));return !!data?.access_token;},
    async signIn(email,password){const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});store(sessionFrom(data));return user();},
    async signOut(){try{if(session)await authReq('/auth/v1/logout',{method:'POST'});}finally{clear();}},
    clearSession:clear,user,
    async recover(email){await request('/auth/v1/recover?redirect_to='+encodeURIComponent(redirect.href),{method:'POST',body:{email}});},
    async updatePassword(password){return authReq('/auth/v1/user',{method:'PUT',body:{password}});},
    async acceptRedirect(fragment){
      const p=new URLSearchParams(fragment.replace(/^#/,''));if(!['signup','recovery','email'].includes(p.get('type')))return null;
      const kind=p.get('type');store(sessionFrom({access_token:p.get('access_token'),refresh_token:p.get('refresh_token'),expires_at:p.get('expires_at'),expires_in:p.get('expires_in')}));try{await user();return kind;}catch(e){clear();throw e;}
    },
    async listHouseholds(){const u=await user();return authReq('/rest/v1/mahal_memberships?select=household_id,role,mahal_households(id,name,owner_id)&user_id=eq.'+assertId(u.id));},
    createHousehold:name=>rpc('mahal_create_household',{p_name:String(name)}),
    async listMembers(h){return authReq('/rest/v1/mahal_memberships?select=user_id,role,joined_email,joined_at&household_id=eq.'+assertId(h)+'&order=joined_at.asc');},
    invite:async(h,email,role)=>first(await rpc('mahal_invite',{p_household:assertId(h),p_email:String(email),p_role:assertRole(role)})),
    listInvites:h=>rpc('mahal_list_invites',{p_household:assertId(h)}),
    revokeInvite:(h,i)=>rpc('mahal_revoke_invite',{p_household:assertId(h),p_invite:assertId(i)}),
    async acceptInvite(code){let c=String(code).trim().toLowerCase();if(!/^[0-9a-f]{64}$/.test(c))throw Error('Invalid invitation code.');return rpc('mahal_accept_invite',{p_code:c});},
    setMemberRole:(h,u,role)=>rpc('mahal_set_member_role',{p_household:assertId(h),p_member:assertId(u),p_role:assertRole(role)}),
    removeMember:(h,u)=>rpc('mahal_remove_member',{p_household:assertId(h),p_member:assertId(u)}),
    setCoOwner:(h,u,role)=>rpc('mahal_set_co_owner',{p_household:assertId(h),p_member:assertId(u),p_role:assertCoRole(role)}),
    removeCoOwner:(h,u)=>rpc('mahal_remove_co_owner',{p_household:assertId(h),p_member:assertId(u)}),
    async readDocument(h){
      const hh=assertId(h),u=await user();const memberships=await authReq('/rest/v1/mahal_memberships?select=role,mahal_households(owner_id)&household_id=eq.'+hh+'&user_id=eq.'+assertId(u.id));
      if(!Array.isArray(memberships)||memberships.length!==1)throw Error('Household unavailable.');
      const d=first(await authReq('/rest/v1/mahal_documents?select=version,data,updated_at&household_id=eq.'+hh));
      return {role:memberships[0].role,owner_id:ownerId(memberships[0].mahal_households),version:d?revision(d.version):0,data:d?checked(d.data):null,updated_at:d?.updated_at||null};
    },
    readFood:(h,week)=>rpc('mahal_food_get',{p_household_id:assertId(h),p_week:String(week)}),
    saveFoodPlan:(h,week,expected,plan,displayName)=>rpc('mahal_food_save_plan',{p_household_id:assertId(h),p_week:String(week),p_expected_version:revision(expected),p_plan:plan,p_display_name:String(displayName||'')}),
    checkFood:(h,week,expected,key,checked)=>rpc('mahal_food_check',{p_household_id:assertId(h),p_week:String(week),p_expected_version:revision(expected),p_key:String(key),p_checked:!!checked}),
    async saveDocument(h,expected,state,consent){
      if(consent!==true)throw Error('Confirm uploading this selected snapshot first.');
      const r=first(await rpc('mahal_save_document',{p_household:assertId(h),p_expected_version:revision(expected),p_data:checked(state)}));
      if(typeof r?.ok!=='boolean')throw Error('Invalid sync result.');return r.ok?{ok:true,version:revision(r.version)}:{ok:false,conflict:true,serverVersion:revision(r.version)};
    }
  });
}
function mount({container,config,getLocalState,validateState,downloadFile=(name,data)=>{const a=document.createElement('a');let u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}}){
  if(!container||typeof getLocalState!=='function'||typeof validateState!=='function')throw Error('Missing account view hooks.');
  let api=null,u=null,households=[],selected=null,remote=null,draft=null,invites=[],members=[],view='login',message='',error='',busy=false,issuedCode='',destroyed=false,operation=0,food=null,foodRoot=null,foodRole=null,managementReady=false;
  const classes={section:'mahal-account-card',row:'mahal-account-row',button:'mahal-account-button'};
  const el=(tag,text='',className='')=>{let e=document.createElement(tag);if(text)e.textContent=text;if(className)e.className=className;return e;};
  const add=(parent,...children)=>{for(const child of children)if(child)parent.append(child);return parent;};
  function field(label,type='text',placeholder=''){const box=el('label',label,'mahal-account-field'),input=el('input');input.type=type;input.placeholder=placeholder;input.required=true;box.append(input);return {box,input};}
  function button(label,fn,disabled=false){let b=el('button',label,classes.button);b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;}
  function card(title,body){let c=el('section','',classes.section);c.append(el('h3',title));if(body)c.append(el('p',body));return c;}
  function summary(s){if(!s)return 'Empty cloud household; no family data has been uploaded.';return [`${s.transactions?.length||0} transactions`,`${s.grocery?.items?.length||0} grocery items`,`${s.pots?.length||0} savings pots`,`${s.bills?.length||0} bills`].join(' · ');}
  function dropFood(){if(food)food.destroy();food=null;foodRoot=null;foodRole=null;}
  function dropCloud(){dropFood();selected=null;remote=null;draft=null;invites=[];members=[];managementReady=false;issuedCode='';}
  function loggedOut(){u=null;households=[];dropCloud();view='login';}
  function requireNoDraft(){if(draft)throw Error('Export or cancel the pending snapshot before switching households.');if(food?.isBusy())throw Error('The shared food request is still running. Please wait.');if(food?.hasDraft())throw Error('Save or discard your unsaved meal changes before switching households.');}
  function showFood(wrap){
    if(!globalThis.MahalSharedFood||!config?.sharedFoodEnabled)return;
    if(food&&foodRole!==selected.role)dropFood();
    const mountedNow=!food;if(mountedNow){foodRoot=el('section','','mahal-account-card mahal-food');foodRoot.id='shared-meals';foodRole=selected.role;food=globalThis.MahalSharedFood.mount({container:foodRoot,M:globalThis.Mahal,api,household:{...selected},user:u,getRecipes:()=>getLocalState()?.meals?.recipes,onSessionEnd:()=>{if(!api?.hasSession()){loggedOut();message='Sign-in expired. Please sign in again.';draw();}}});}
    add(wrap,foodRoot);if(mountedNow&&location.hash==='#shared-meals'){const focusNode=foodRoot;requestAnimationFrame(()=>{if(focusNode===foodRoot&&focusNode.isConnected)focusNode.scrollIntoView({block:'start'});});}
  }
  function foodShortcut(){return !!config?.sharedFoodEnabled&&location.hash==='#shared-meals';}
  async function loadManagement(){managementReady=false;members=[];invites=[];issuedCode='';if(selected?.role==='owner'){const h=selected.id,m=await api.listMembers(h),i=await api.listInvites(h);if(!Array.isArray(m)||!Array.isArray(i))throw Error('Could not verify household access.');members=m;invites=i;managementReady=true;}}
  async function refreshAccess(){if(!selected)return;const memberships=await api.listHouseholds(),match=memberships.find(m=>m.household_id===selected.id);if(!match){dropCloud();throw Error('Household unavailable.');}selected.role=match.role;selected.owner_id=ownerId(match.mahal_households);households=memberships;await loadManagement();}
  async function loadSelected(){if(!selected)return;if(foodShortcut()&&!remote){await refreshAccess();return;}await loadRemote();}
  function manageHousehold(wrap){
    if(!selected)return;
    if(selected.role!=='owner'){add(wrap,card('Your household access',roleLabel(selected.role,u.id,selected.owner_id)+' · Only the existing primary owner can grant co-owner access to a verified household member. You cannot promote yourself.'));return;}
    const primary=primaryOwner(selected.role,u.id,selected.owner_id),m=card('Household access',roleLabel(selected.role,u.id,selected.owner_id)+' · Both owners may manage ordinary editor/viewer roles and invitations. Only the primary owner can grant, demote or remove a co-owner; primary ownership is protected.');
    if(!managementReady){add(m,el('p','Refresh to verify members and invitation state.'),button('Refresh household access',()=>run(refreshAccess),busy));add(wrap,m);return;}
    const e=field('Invite email','email'),r=el('select');for(const v of ['editor','viewer']){let op=el('option',v);op.value=v;r.append(op);}add(m,el('p','Invite a verified account as editor or viewer. Codes expire after 48 hours and work once. Owner promotion requires an already accepted invitation.'),e.box,r,button('Generate invite code',()=>run(async()=>{if(!e.input.reportValidity())return;const i=await api.invite(selected.id,e.input.value,r.value);issuedCode=i.invite_code;invites=await api.listInvites(selected.id);message='Share the code privately only with the invited email address.';}),busy));
    if(issuedCode)add(m,el('code',issuedCode,'mahal-account-code'),button('Copy invitation code',()=>run(async()=>{await navigator.clipboard.writeText(issuedCode);message='Invitation code copied.';}),busy),button('Hide code',()=>{issuedCode='';draw();},busy));
    const ownerCount=members.filter(x=>x.role==='owner').length;
    if(primary)add(m,el('p',ownerCount>=2?'Co-owner seat is occupied (maximum two owners). Demote or remove the existing co-owner before promoting another.':'One co-owner seat is available. Invite as editor or viewer, wait until the invitation is accepted, then grant co-owner access.','mahal-account-muted'));
    for(const member of members){
      const row=el('div','',classes.row),actions=ownerActions({id:u.id,role:selected.role},selected.owner_id,members,member),email=String(member.joined_email);
      add(row,el('span',email+' • '+roleLabel(member.role,member.user_id,selected.owner_id)));
      if(actions.ordinary){
        add(row,button(member.role==='editor'?'Make viewer':'Make editor',()=>run(async()=>{await api.setMemberRole(selected.id,member.user_id,member.role==='editor'?'viewer':'editor');await refreshAccess();}),busy),button('Remove member',()=>{if(!busy&&window.confirm('Remove '+email+' from this household?'))run(async()=>{await api.removeMember(selected.id,member.user_id);await refreshAccess();});},busy));
      }
      if(actions.promote)add(row,button('Grant co-owner access',()=>{if(!busy&&window.confirm('Grant co-owner access to '+email+'? This person can read and update household records and manage ordinary members and invitations. They cannot change primary ownership, promote another owner or remove an owner. Only the primary owner can revoke their co-owner access.'))run(async()=>{await api.setCoOwner(selected.id,member.user_id,'owner');await refreshAccess();message='Co-owner access granted to '+email+'.';});},busy));
      if(actions.manageCo){
        for(const role of ['editor','viewer'])add(row,button('Demote co-owner to '+role,()=>{if(!busy&&window.confirm('Demote '+email+' from co-owner to '+role+'? They will lose owner permissions but retain '+role+' membership.'))run(async()=>{await api.setCoOwner(selected.id,member.user_id,role);await refreshAccess();message='Co-owner demoted to '+role+'.';});},busy));
        add(row,button('Remove co-owner',()=>{if(!busy&&window.confirm('Remove '+email+' as co-owner and revoke all their access to this household? Shared household records remain in the household.'))run(async()=>{await api.removeCoOwner(selected.id,member.user_id);await refreshAccess();message='Co-owner access removed.';});},busy));
      }
      add(m,row);
    }
    for(const i of invites){const row=el('div','',classes.row);add(row,el('span',i.email+' • '+(i.redeemed_at?'Accepted':i.revoked_at?'Revoked':new Date(i.expires_at)<new Date()?'Expired':'Pending')));if(!i.redeemed_at&&!i.revoked_at)add(row,button('Revoke',()=>run(async()=>{await api.revokeInvite(selected.id,i.id);await refreshAccess();}),busy));add(m,row);}
    add(m,button('Refresh household access',()=>run(refreshAccess),busy));add(wrap,m);
  }
  function draw(){if(destroyed)return;container.replaceChildren();let wrap=el('div','','mahal-account'),top=card('🔒 Private Mahal accounts','Your current offline records stay on this device until you explicitly upload a reviewed snapshot.');
    add(wrap,top);if(error)add(wrap,el('p',error,'mahal-account-error'));if(message)add(wrap,el('p',message,'mahal-account-message'));if(busy)add(wrap,el('p','Working…','mahal-account-muted'));
    if(!api){top.append(el('p','Online accounts are not connected yet. The offline app continues to work.'));container.append(wrap);return;}
    if(!u||view==='password'){
      const isPassword=view==='password',recover=view==='recover',register=view==='register';
      const c=card(isPassword?'Set a new password':recover?'Reset your password':register?'Create an account':'Sign in');
      const email=field('Email','email','you@example.com'),pass=field('Password','password','At least 8 characters');pass.input.autocomplete=isPassword||register?'new-password':'current-password';pass.input.minLength=8;
      if(!isPassword)c.append(email.box);if(!recover)c.append(pass.box);
      c.append(button(isPassword?'Update password':recover?'Send reset email':register?'Register':'Sign in',()=>run(async()=>{
        if(isPassword){if(pass.input.value.length<8)throw Error('Use at least eight characters.');await api.updatePassword(pass.input.value);await api.signOut();loggedOut();message='Password updated. Sign in again.';return;}
        if(!email.input.reportValidity())return;if(!recover&&(pass.input.value.length<8||!pass.input.reportValidity()))throw Error('Use at least eight characters.');
        if(recover){await api.recover(email.input.value);view='login';message='If the account exists, a reset link is on its way.';return;}
        if(register){let ready=await api.signUp(email.input.value,pass.input.value);if(!ready){view='login';message='Check your email and confirm the account before signing in.';return;}}
        else await api.signIn(email.input.value,pass.input.value);
        await loadAccount();
      }),busy));
      if(!isPassword)add(c,button(register||recover?'Back to sign in':'Create account',()=>{view=register||recover?'login':'register';error='';message='';draw();},busy),view==='login'?button('Forgot password',()=>{view='recover';draw();},busy):null);
      add(wrap,c);container.append(wrap);return;
    }
    add(top,el('p','Signed in: '+u.email,'mahal-account-muted'),button('Sign out',()=>{if(food?.isBusy()){error='Please wait for the shared food request before signing out.';draw();return;}if(food?.hasDraft()&&!window.confirm('Discard the unsaved meal plan and sign out? Saved household data will remain unchanged.'))return;if(draft&&!window.confirm('Sign out and clear the pending cloud upload? Your original local records will remain unchanged. Export the pending copy first if needed.'))return;run(async()=>{loggedOut();try{await api.signOut();}finally{api.clearSession();}});},busy));
    let hh=card('Your households','Create your own or accept an invitation sent to your verified email.');
    for(const m of households){let h=m.mahal_households;if(!h)continue;add(hh,button(h.name+' • '+roleLabel(m.role,u.id,ownerId(h)),()=>run(async()=>{requireNoDraft();dropCloud();selected={id:h.id,name:h.name,role:m.role,owner_id:ownerId(h)};await loadSelected();}),busy));}
    let name=field('New household name'),code=field('Invite code','text','64-character invite code');
    add(hh,name.box,button('Create private household',()=>run(async()=>{requireNoDraft();if(!name.input.reportValidity())return;let id=await api.createHousehold(name.input.value);await loadAccount();selected={id,name:name.input.value.trim(),role:'owner',owner_id:null};await loadSelected();}),busy),code.box,button('Accept invitation',()=>run(async()=>{requireNoDraft();let id=await api.acceptInvite(code.input.value);await loadAccount();let m=households.find(x=>x.household_id===id);if(m){selected={id,name:m.mahal_households.name,role:m.role,owner_id:ownerId(m.mahal_households)};await loadSelected();}else message='Invitation accepted. Select your household.';}),busy));
    add(wrap,hh);
    if(draft&&(!remote||!['owner','editor'].includes(selected?.role))){const pending=card('Pending local copy','Cloud access or connection changed. Your reviewed local copy is preserved.');add(pending,button('Export pending copy',()=>downloadFile('mahal-pending-upload.json',draft.data),busy),button('Cancel pending upload',()=>{draft=null;draw();},busy));add(wrap,pending);}
    if(selected&&!remote&&foodShortcut()){showFood(wrap);const manual=card('Separate manual cloud backups','Private finance snapshots are not opened automatically from shared meals.');add(manual,button('Open manual cloud backup controls',()=>run(loadRemote),busy));add(wrap,manual);}
    if(selected&&remote){const c=card(selected.name,roleLabel(selected.role,u.id,selected.owner_id)+' • Cloud revision '+remote.version);add(c,el('p',summary(remote.data)),button('Refresh cloud snapshot',()=>run(loadRemote),busy),button('Download cloud backup',()=>{if(remote.data)downloadFile('mahal-cloud-'+selected.id.slice(0,8)+'-v'+remote.version+'.json',remote.data);},busy||!remote.data));
      if(['owner','editor'].includes(selected.role)){
        if(!draft)add(c,button('Review local snapshot for upload',()=>run(async()=>{let data=validateState(JSON.parse(JSON.stringify(getLocalState())));draft={householdId:selected.id,baseVersion:remote.version,data};message='Review the selected local copy and cloud revision before uploading.';}),busy));
        else if(draft.householdId===selected.id){
          add(c,el('h4','Pending upload'),el('p',summary(draft.data)),el('p',draft.baseVersion===0?'This will create the initial cloud snapshot.':'This replaces cloud revision '+draft.baseVersion+' with the reviewed local copy.'),button('Export pending copy',()=>downloadFile('mahal-pending-upload.json',draft.data),busy),button('Cancel pending upload',()=>{draft=null;message='';draw();},busy));
          const confirm=el('label','I confirm uploading the reviewed household data.','mahal-account-confirm'),check=el('input');check.type='checkbox';confirm.prepend(check);add(c,confirm,button('Upload reviewed snapshot',()=>run(async()=>{if(!check.checked)throw Error('Select the confirmation checkbox first.');const r=await api.saveDocument(draft.householdId,draft.baseVersion,draft.data,true);if(!r.ok){message='Conflict: cloud revision '+r.serverVersion+' is newer. Your pending copy is preserved. Export it and refresh, then cancel/review only after reconciling both copies.';return;}draft=null;await loadRemote();message='Cloud snapshot saved as revision '+r.version+'.';}),busy));
        }
        add(c,el('p','No automatic merging or restore: download a cloud backup, review it, then use the separate local backup restore only if you intend to replace local data. Local and cloud remain separate.','mahal-account-muted'));
      }
      showFood(wrap);
      add(wrap,c);

    }
    if(selected)manageHousehold(wrap);
    container.append(wrap);
  }
  async function loadAccount(){u=await api.user();households=await api.listHouseholds();view='households';}
  async function loadRemote(){if(!selected)return;remote=null;members=[];invites=[];managementReady=false;issuedCode='';try{remote=await api.readDocument(selected.id);}catch(e){dropFood();throw e;}selected.role=remote.role;selected.owner_id=remote.owner_id;const item=households.find(x=>x.household_id===selected.id);if(item){item.role=selected.role;if(item.mahal_households)item.mahal_households.owner_id=selected.owner_id;}await loadManagement();}
  async function run(fn){if(busy||destroyed)return;const op=++operation;busy=true;message='';error='';// Keep field values until fn has read them.
    try{await fn();}catch(e){error=e?.message||'Account request failed.';if(!api?.hasSession())loggedOut();}finally{if(op===operation&&!destroyed){busy=false;draw();}}}
  if(config?.url&&config?.publishableKey){try{let r=config.redirectTo||location.origin+location.pathname;api=makeApi({url:config.url,publishableKey:config.publishableKey,redirectTo:r,storage:window.sessionStorage,validateState});}catch(e){error=e.message;}}
  draw();
  if(api){const fragment=location.hash;const p=new URLSearchParams(fragment.replace(/^#/,''));if(p.has('access_token')&&['signup','recovery','email'].includes(p.get('type'))){history.replaceState(history.state,'',location.pathname+location.search);run(async()=>{const k=await api.acceptRedirect(fragment);if(k==='recovery'){view='password';u=null;}else await loadAccount();});}else if(api.hasSession())run(loadAccount);}
  return {destroy(){destroyed=true;operation++;dropCloud();u=null;households=[];container.replaceChildren();},refresh(){if(api?.hasSession())run(async()=>{await loadAccount();if(selected)await loadSelected();});}};
}
return {makeApi,mount,roleLabel,ownerActions};
});
