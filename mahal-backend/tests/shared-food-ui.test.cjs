/* Run with: node --test mahal-backend/tests/shared-food-ui.test.cjs (same checkout). */
'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const M=require('../../public/financetracker/core-v6.js');
const F=require('../../public/financetracker/shared-food-v1.js');
const A=require('../../public/financetracker/account-ui-v2.js');
const week='2027-01-04',hh='12345678-1234-1234-1234-123456789012',uuid='fedcba98-1234-1234-1234-123456789012', user={id:uuid,email:'fixture@example.invalid'},other={id:'87654321-1234-1234-1234-123456789012',email:'other@example.invalid'};
const recipes=M.newState().meals.recipes,clone=x=>JSON.parse(JSON.stringify(x)),plan0=()=>({slots:{},stock:[]});
function fixtureAPI(){
  let server={ok:true,week,version:0,plan:plan0(),ingredients:[],planner:null},writes=[],failRead=false,failWrite=false;
  const result=(ok=true)=>({...clone(server),ok});
  const api={hasSession:()=>true,readFood:async(h,w)=>{assert.equal(h,hh);assert.equal(w,week);if(failRead)throw Error('offline');return result();},
    saveFoodPlan:async(h,w,v,p,name)=>{assert.equal(h,hh);assert.equal(w,week);if(failWrite)throw Error('offline');writes.push({p:clone(p),expected:v,name});if(v!==server.version)return result(false);let rows=F.previewRows(M,w,p);rows=rows.map(x=>({...x,checked:!!server.ingredients.find(y=>y.key===x.key&&y.need===x.need&&y.checked)}));server={ok:true,week,version:v+1,plan:clone(p),ingredients:rows,planner:{user_id:user.id,email:user.email,display_name:name,planned_at:'2027-01-04T00:00:00Z'}};return result();},
    checkFood:async(h,w,v,k,checked)=>{assert.equal(h,hh);assert.equal(w,week);if(failWrite)throw Error('offline');if(v!==server.version)return result(false);let row=server.ingredients.find(x=>x.key===k);assert.ok(row);row.checked=checked;server.version++;return result();}};
  return {api,writes,externalChange(){server.version++;server.planner={user_id:other.id,email:other.email,display_name:'Other owner',planned_at:'2027-01-04T00:01:00Z'};},setReadFail(x){failRead=x},setWriteFail(x){failWrite=x},get:()=>clone(server)};
}
function mk(api,role='editor'){return F.model(M,{api,household:{id:hh,role},week,user,recipes});}
test('generate fills 21 slots, keeps edits, uses local recipe catalog and has no duplicate ingredient keys',()=>{
  let p=plan0();p.slots['0-0']=M.snapshotRecipe(recipes[0],3);
  let out=F.generateWeek(M,week,p,recipes,6);assert.equal(out.filled,20);assert.equal(Object.keys(out.plan.slots).length,21);assert.equal(out.plan.slots['0-0'].servings,3);
  let again=F.generateWeek(M,week,out.plan,recipes,6);assert.equal(again.filled,0);assert.deepEqual(out.plan,again.plan);
  let rows=F.previewRows(M,week,out.plan);assert.equal(new Set(rows.map(i=>i.key)).size,rows.length);assert.ok(rows.length>0);assert.ok(rows.every(i=>Number.isSafeInteger(i.need)));
});
test('canonical grocery quantities combine ingredients and subtract pantry; no finance fields allowed through projection',()=>{
  let p=plan0();let adobo=recipes.find(r=>r.id==='starter-adobo');p.slots['0-1']={...M.snapshotRecipe(adobo,6),bank:'NO'};p.slots['1-1']=M.snapshotRecipe(adobo,6);p.stock=[{name:'Chicken',unit:'g',qty:500000,price:9}];p.transactions=[{secret:'NO'}];
  let projected=F.planOnly(M,week,p);assert.deepEqual(Object.keys(projected).sort(),['slots','stock']);assert.equal(projected.slots['0-1'].bank,undefined);assert.equal(projected.stock[0].price,undefined);
  let chicken=F.previewRows(M,week,p).find(i=>i.name==='Chicken');assert.equal(chicken.qty,2400);assert.equal(chicken.have,500);assert.equal(chicken.need,1900);
});
test('save then check preserves authenticated planner; equivalent checklist check persists, changed need resets only affected item',async()=>{
  let f=fixtureAPI(),m=mk(f.api);await m.load();assert.equal(m.get().remote.version,0);await m.generate(6);assert.equal(m.get().dirty,true);
  assert.deepEqual(await m.save('Fixture planner'),{ok:true});let r=m.get().remote;assert.equal(r.planner.email,user.email);assert.equal(r.planner.display_name,'Fixture planner');
  let item=r.ingredients.find(x=>x.name==='Chicken');assert.ok(item.need>0);assert.deepEqual(await m.check(item.key,true),{ok:true});
  assert.equal(m.get().remote.planner.user_id,user.id);assert.equal(m.get().remote.planner.planned_at,r.planner.planned_at);assert.equal(m.get().remote.ingredients.find(x=>x.key===item.key).checked,true);
  m.modify(p=>p.stock.push({name:'Ginger',unit:'kg',qty:1}));await m.save('Fixture planner');assert.equal(m.get().remote.ingredients.find(x=>x.key===item.key).checked,true);
  m.modify(p=>p.stock.push({name:'Chicken',unit:'kg',qty:100}));await m.save('Fixture planner');assert.equal(m.get().remote.ingredients.find(x=>x.key===item.key).checked,false);
  assert.deepEqual(Object.keys(f.writes[0].p).sort(),['slots','stock']);
});
test('stale plan never overwrites: returns latest, preserves local draft, blocks saves until discard',async()=>{
  let f=fixtureAPI(),m=mk(f.api);await m.load();await m.generate(6);await m.save('Fixture planner');m.modify(p=>{p.slots['0-0'].servings=7;});f.externalChange();
  assert.deepEqual(await m.save('Fixture planner'),{ok:false});assert.equal(m.get().conflict,true);assert.equal(m.get().draft.slots['0-0'].servings,7);assert.notEqual(m.get().remote.plan.slots['0-0'].servings,7);assert.equal(m.get().remote.planner.email,other.email);await assert.rejects(()=>m.save('Fixture planner'),/safe draft/);
  m.discard();assert.equal(m.get().dirty,false);assert.deepEqual(m.get().draft,m.get().remote.plan);
});
test('viewer cannot mutate and offline error keeps unsaved plan locked',async()=>{
  let f=fixtureAPI(),v=mk(f.api,'viewer');await v.load();assert.throws(()=>v.modify(()=>{}),/edit access/);await assert.rejects(()=>v.generate(6),/edit access/);await assert.rejects(()=>v.check('x',true),/edit access/);await assert.rejects(()=>v.save('x'),/edit access/);
  let m=mk(f.api);await m.load();await m.generate(6);f.setWriteFail(true);await assert.rejects(()=>m.save('x'),/offline/);assert.equal(m.get().dirty,true);assert.equal(m.get().available,false);await assert.rejects(()=>m.save('x'),/edit access/);f.setWriteFail(false);await m.reloadKeepDraft();assert.equal(m.get().dirty,true);assert.equal(m.get().available,true);
});
test('household state does not permit week change while draft exists and disposed component rejects use',async()=>{
  let f=fixtureAPI(),m=mk(f.api);await m.load();await m.generate(6);await assert.rejects(()=>m.changeWeek(week),/Save or discard/);m.dispose();assert.equal(m.get().draft,null);await assert.rejects(()=>m.load(),/selection changed/);
});
test('account authenticated RPC methods send only intended food parameters; no snapshot or secret',async()=>{
  const session={access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+300};let requests=[];
  const storage={getItem:()=>JSON.stringify(session),setItem:()=>{},removeItem:()=>{}},fetcher=async(url,opts)=>{requests.push({url,opts});return {ok:true,json:async()=>({ok:true})}};
  const api=A.makeApi({url:'https://example.invalid',publishableKey:'sb_publishable_fixture',redirectTo:'https://mahal.example.invalid/account.html',storage,fetcher,validateState:M.validate});
  const p=plan0();await api.readFood(hh,week);await api.saveFoodPlan(hh,week,2,p,'Fixture');await api.checkFood(hh,week,3,'["chicken","kg"]',true);
  assert.deepEqual(requests.map(x=>new URL(x.url).pathname),['/rest/v1/rpc/mahal_food_get','/rest/v1/rpc/mahal_food_save_plan','/rest/v1/rpc/mahal_food_check']);
  assert.deepEqual(JSON.parse(requests[0].opts.body),{p_household_id:hh,p_week:week});
  assert.deepEqual(JSON.parse(requests[1].opts.body),{p_household_id:hh,p_week:week,p_expected_version:2,p_plan:p,p_display_name:'Fixture'});
  assert.deepEqual(JSON.parse(requests[2].opts.body),{p_household_id:hh,p_week:week,p_expected_version:3,p_key:'["chicken","kg"]',p_checked:true});
  assert.ok(requests.every(x=>x.opts.headers.Authorization==='Bearer fixture-access'&&x.opts.headers.apikey==='sb_publishable_fixture'&&x.opts.cache==='no-store'));
});

test('historical deleted planner identity remains displayable without inventing a new author',()=>{
  const initial={ok:true,week,version:1,plan:plan0(),ingredients:[],planner:{user_id:null,email:'fixture@example.invalid',display_name:'Former member',planned_at:'2027-01-04T00:00:00Z'}};
  const r=F.stateFrom(M,week,initial);assert.equal(r.planner.user_id,null);assert.equal(r.planner.email,'fixture@example.invalid');assert.equal(r.planner.display_name,'Former member');
});
