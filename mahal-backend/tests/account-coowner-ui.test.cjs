/* Run: node --test mahal-backend/tests/account-coowner-ui.test.cjs. All fixtures fictional; no live account calls. */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../../public/financetracker/account-ui-v3.js');
const H='12345678-1234-1234-1234-123456789012',PRIMARY='11111111-1234-1234-1234-123456789012',CO='22222222-1234-1234-1234-123456789012',EDITOR='33333333-1234-1234-1234-123456789012',VIEWER='44444444-1234-1234-1234-123456789012';
const member=(id,role)=>({user_id:id,role,joined_email:id.slice(0,8)+'@example.invalid',joined_at:'2027-01-02T00:00:00Z'});
const primary=member(PRIMARY,'owner'),co=member(CO,'owner'),editor=member(EDITOR,'editor'),viewer=member(VIEWER,'viewer');
const actor=(x)=>({id:x.user_id,role:x.role});
const makeApi=fetcher=>A.makeApi({url:'https://fixture.example.invalid',publishableKey:'sb_publishable_fixture',redirectTo:'https://fixture.example.invalid/account.html',storage:{getItem:()=>JSON.stringify({access_token:'fictional-access',refresh_token:'fictional-refresh',expires_at:Math.floor(Date.now()/1000)+500}),setItem(){},removeItem(){}},fetcher,validateState:x=>x});
test('role labels distinguish primary, co-owner and unknown metadata',()=>{
  assert.equal(A.roleLabel('owner',PRIMARY,PRIMARY),'Primary owner');
  assert.equal(A.roleLabel('owner',CO,PRIMARY),'Co-owner');
  assert.equal(A.roleLabel('owner',CO,null),'Owner (primary status unverified)');
  assert.equal(A.roleLabel('editor',EDITOR,PRIMARY),'editor');
});
test('primary only grants one co-owner seat; cannot self-promote',()=>{
  assert.deepEqual(A.ownerActions(actor(primary),PRIMARY,[primary,editor,viewer],editor),{ordinary:true,promote:true,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(primary),PRIMARY,[primary,co,editor],editor),{ordinary:true,promote:false,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(primary),PRIMARY,[primary,co,editor],co),{ordinary:false,promote:false,manageCo:true});
  assert.deepEqual(A.ownerActions(actor(primary),PRIMARY,[primary,co,editor],primary),{ordinary:false,promote:false,manageCo:false});
});
test('co-owner manages ordinary members, never owners; editor/viewer cannot grant access; unknown primary fails closed',()=>{
  assert.deepEqual(A.ownerActions(actor(co),PRIMARY,[primary,co,editor],editor),{ordinary:true,promote:false,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(co),PRIMARY,[primary,co,editor],primary),{ordinary:false,promote:false,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(editor),PRIMARY,[primary,editor],editor),{ordinary:false,promote:false,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(viewer),PRIMARY,[primary,editor,viewer],editor),{ordinary:false,promote:false,manageCo:false});
  assert.deepEqual(A.ownerActions(actor(primary),null,[primary,co,editor],co),{ordinary:false,promote:false,manageCo:false});
  assert.equal(A.ownerActions(actor(primary),PRIMARY,[co,editor],editor).promote,false);
});
test('co-owner RPCs use exact primary-only backend contract, ordinary invites/role cannot use owner',async()=>{
  let calls=[];const api=makeApi(async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>null};});
  await api.setCoOwner(H,CO,'owner');await api.setCoOwner(H,CO,'editor');await api.setCoOwner(H,CO,'viewer');await api.removeCoOwner(H,CO);
  assert.deepEqual(calls.map(c=>new URL(c.url).pathname),['/rest/v1/rpc/mahal_set_co_owner','/rest/v1/rpc/mahal_set_co_owner','/rest/v1/rpc/mahal_set_co_owner','/rest/v1/rpc/mahal_remove_co_owner']);
  assert.deepEqual(calls.map(c=>JSON.parse(c.opts.body)),[{p_household:H,p_member:CO,p_role:'owner'},{p_household:H,p_member:CO,p_role:'editor'},{p_household:H,p_member:CO,p_role:'viewer'},{p_household:H,p_member:CO}]);
  await assert.rejects(()=>api.invite(H,'fixture@example.invalid','owner'),/editor or viewer/);
  assert.throws(()=>api.setMemberRole(H,EDITOR,'owner'),/editor or viewer/);
  assert.equal(calls.length,4);
  assert.ok(calls.every(c=>c.opts.headers.Authorization==='Bearer fictional-access'&&c.opts.cache==='no-store'));
});
test('verified membership household metadata carries primary owner ID from server',async()=>{
  const calls=[],api=makeApi(async(url,opts)=>{calls.push(url);let value;
    if(url.endsWith('/auth/v1/user'))value={id:CO,email:'co@example.invalid',email_confirmed_at:'fixture'};
    else if(url.includes('mahal_memberships'))value=[{household_id:H,role:'owner',mahal_households:{id:H,name:'Fixture',owner_id:PRIMARY}}];
    else if(url.includes('mahal_documents'))value=[];
    else throw Error('Unexpected fixture endpoint.');
    return {ok:true,json:async()=>value};});
  let rows=await api.listHouseholds();assert.equal(rows[0].mahal_households.owner_id,PRIMARY);
  let doc=await api.readDocument(H);assert.equal(doc.role,'owner');assert.equal(doc.owner_id,PRIMARY);assert.equal(doc.version,0);
  assert.ok(calls.some(x=>x.includes('mahal_households(id,name,owner_id)')));
  assert.ok(calls.some(x=>x.includes('mahal_households(owner_id)')));
});

class FixtureElement{
 constructor(tag){this.tagName=tag;this.children=[];this.textContent='';this.handlers={};this.isConnected=true;}
 append(...x){this.children.push(...x);}prepend(x){this.children.unshift(x);}replaceChildren(...x){this.children=[...x];}
 addEventListener(k,f){this.handlers[k]=f;}scrollIntoView(){this.scrolled=true;}
}
const flatten=e=>[e,...e.children.flatMap(flatten)],byBtn=(root,t)=>flatten(root).filter(x=>x.tagName==='button'&&x.textContent===t);
const flush=()=>new Promise(r=>setImmediate(r));
async function domFixture(id,initial,primaryId=PRIMARY,hash='#shared-meals'){
 const root=new FixtureElement('main'),calls=[],confirms=[];let members=JSON.parse(JSON.stringify(initial)),allow=false;
 global.window={sessionStorage:{getItem:()=>JSON.stringify({access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+500}),setItem(){},removeItem(){}},confirm:m=>{confirms.push(m);return allow;}};
 global.location={hash,origin:'https://fixture.example.invalid',pathname:'/account.html',search:''};global.document={createElement:t=>new FixtureElement(t)};global.requestAnimationFrame=f=>setImmediate(f);
 global.MahalSharedFood={mount:()=>({destroy(){},isBusy:()=>false,hasDraft:()=>false})};global.Mahal={};
 global.fetch=async(url,opts)=>{calls.push({url,opts});let value;
  if(url.endsWith('/auth/v1/user'))value={id,email:'fixture@example.invalid',email_confirmed_at:'fixture'};
  else if(url.includes('mahal_memberships?select=household_id'))value=[{household_id:H,role:members.find(x=>x.user_id===id).role,mahal_households:{id:H,name:'Fixture household',owner_id:primaryId}}];
  else if(url.includes('mahal_memberships?select=user_id'))value=JSON.parse(JSON.stringify(members));
  else if(url.includes('mahal_memberships?select=role'))value=[{role:members.find(x=>x.user_id===id).role,mahal_households:{owner_id:primaryId}}];
  else if(url.includes('mahal_documents'))value=[];
  else if(url.endsWith('/mahal_list_invites'))value=[];
  else if(url.endsWith('/mahal_set_co_owner')){const p=JSON.parse(opts.body);members.find(x=>x.user_id===p.p_member).role=p.p_role;value=null;}
  else if(url.endsWith('/mahal_remove_co_owner')){const p=JSON.parse(opts.body);members=members.filter(x=>x.user_id!==p.p_member);value=null;}
  else throw Error('Unexpected fixture endpoint '+url);
  return {ok:true,json:async()=>value};};
 const ui=A.mount({container:root,config:{url:'https://fixture.example.invalid',publishableKey:'sb_publishable_fixture',redirectTo:'https://fixture.example.invalid/account.html',sharedFoodEnabled:true},getLocalState:()=>{throw Error('No local records should be read.');},validateState:x=>x});
 await flush();let choice=flatten(root).find(x=>x.tagName==='button'&&x.textContent.startsWith('Fixture household •'));assert.ok(choice);await choice.handlers.click();await flush();
 return {root,calls,confirms,ui,setConfirm:x=>allow=x,getMembers:()=>members,click:async t=>{let b=byBtn(root,t)[0];assert.ok(b,'Missing '+t);await b.handlers.click();await flush();}};
}
test('mocked account UI: primary promotion requires explicit confirm, refresh shows co-owner; cap/demote/remove controls and no finance read from food shortcut',async()=>{
 const f=await domFixture(PRIMARY,[primary,editor,viewer]);try{
  assert.equal(byBtn(f.root,'Grant co-owner access').length,2);
  await f.click('Grant co-owner access');assert.equal(f.calls.filter(x=>x.url.endsWith('mahal_set_co_owner')).length,0);
  f.setConfirm(true);await f.click('Grant co-owner access');assert.ok(f.confirms.at(-1).includes(editor.joined_email));assert.equal(f.getMembers().find(x=>x.user_id===EDITOR).role,'owner');
  assert.equal(byBtn(f.root,'Grant co-owner access').length,0);assert.equal(byBtn(f.root,'Demote co-owner to editor').length,1);assert.equal(byBtn(f.root,'Demote co-owner to viewer').length,1);assert.equal(byBtn(f.root,'Remove co-owner').length,1);
  assert.ok(flatten(f.root).some(x=>x.textContent===editor.joined_email+' • Co-owner'));
  await f.click('Demote co-owner to viewer');assert.equal(f.getMembers().find(x=>x.user_id===EDITOR).role,'viewer');
  assert.equal(byBtn(f.root,'Grant co-owner access').length,2);await f.click('Grant co-owner access');await f.click('Remove co-owner');
  assert.equal(f.getMembers().some(x=>x.user_id===EDITOR),false);assert.equal(f.calls.filter(x=>x.url.includes('mahal_documents')).length,0);
 }finally{f.ui.destroy();}
});
test('mocked account UI: co-owner retains ordinary management, editor has no owner actions, unverified primary status never grants promotion',async()=>{
 const c=await domFixture(CO,[primary,co,editor],PRIMARY,'');try{
  assert.equal(byBtn(c.root,'Make viewer').length,1);assert.equal(byBtn(c.root,'Remove member').length,1);
  assert.equal(byBtn(c.root,'Grant co-owner access').length,0);assert.equal(byBtn(c.root,'Remove co-owner').length,0);
  assert.ok(flatten(c.root).some(x=>x.textContent===primary.joined_email+' • Primary owner'));
 }finally{c.ui.destroy();}
 const e=await domFixture(EDITOR,[primary,editor]);try{
  assert.equal(byBtn(e.root,'Generate invite code').length,0);assert.equal(byBtn(e.root,'Grant co-owner access').length,0);
  assert.equal(e.calls.filter(x=>x.url.includes('mahal_memberships?select=user_id')).length,0);
 }finally{e.ui.destroy();}
 const u=await domFixture(PRIMARY,[primary,editor],null);try{
  assert.equal(byBtn(u.root,'Grant co-owner access').length,0);assert.equal(byBtn(u.root,'Make viewer').length,1);
 }finally{u.ui.destroy();}
});
