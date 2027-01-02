const assert=require('node:assert/strict'),test=require('node:test');
const {create}=require('../mahal-cloud-client.js');
const H='deadbeef-0000-4000-8000-000000000001',U='deadbeef-0000-4000-8000-000000000002';
function fixture(){
  let calls=[],answer=[{ok:true,version:1}],membership={role:'editor'},doc=null;
  const query=(table)=>{const q={
    select(x){calls.push(['select',table,x]);return q;},eq(k,v){calls.push(['eq',k,v]);return q;},order(){return q;},limit(){return q;},
    maybeSingle:async()=>({data:table==='mahal_memberships'?membership:doc,error:null}),
    then(fn){return Promise.resolve({data:[membership],error:null}).then(fn)}
  };return q;};
  const mock={
    auth:{getUser:async()=>({data:{user:{id:U}}}),getSession:async()=>({data:{session:{user:{id:U}}}}),signOut:async()=>({error:null})},
    rpc:async(n,a)=>{calls.push(['rpc',n,a]);return {data:answer,error:null}},from:query,
    functions:{invoke:async(n,a)=>{calls.push(['function',n,a]);return {data:{reply:'test',proposals:[]},error:null}}}
  };
  const validateState=s=>{if(s.version!==1)throw new Error('bad schema');return s;};
  const c=create({url:'https://example.supabase.co',publishableKey:'sb_publishable_fake',createClient:()=>mock,validateState});
  return {c,calls,setAnswer:x=>answer=x,setMembership:x=>membership=x,setDoc:x=>doc=x};
}
test('constructor never uploads data; require explicit consent',async()=>{const {c,calls}=fixture();assert.equal(calls.length,0);await assert.rejects(()=>c.saveDocument({householdId:H,expectedVersion:0,state:{version:1}}),/Confirm uploading/);assert.equal(calls.length,0);});
test('compare and swap conflict never retries or overwrites',async()=>{const {c,calls,setAnswer}=fixture();setAnswer([{ok:false,version:3}]);const result=await c.saveDocument({householdId:H,expectedVersion:1,state:{version:1,note:'fictional'},explicitConsent:true});assert.deepEqual(result,{ok:false,conflict:true,serverVersion:3});assert.equal(calls.length,1);assert.equal(calls[0][2].p_expected_version,1);});
test('first save with valid data',async()=>{const {c,calls}=fixture();assert.deepEqual(await c.saveDocument({householdId:H,expectedVersion:0,state:{version:1},explicitConsent:true}),{ok:true,version:1});assert.equal(calls[0][1],'mahal_save_document');});
test('reject invalid input, foreign missing membership, secret key',async()=>{const {c,calls,setMembership}=fixture();await assert.rejects(()=>c.saveDocument({householdId:H,expectedVersion:0,state:{version:2},explicitConsent:true}),/bad schema/);assert.equal(calls.length,0);setMembership(null);await assert.rejects(()=>c.readDocument(H),/unavailable/);assert.throws(()=>create({url:'https://example.supabase.co',publishableKey:'sb_secret_xyz',createClient:()=>{},validateState:x=>x}),/public/);});
test('read does not upload, rejects corrupt cloud contents',async()=>{const {c,setDoc}=fixture();assert.deepEqual(await c.readDocument(H),{version:0,data:null,role:'editor'});setDoc({version:2,data:{version:1,foo:'fictional'},updated_at:'test'});assert.deepEqual(await c.readDocument(H),{version:2,data:{version:1,foo:'fictional'},updated_at:'test',role:'editor'});setDoc({version:3,data:{version:2}});await assert.rejects(()=>c.readDocument(H),/bad schema/);});
test('role changes and invite guard',async()=>{const {c,calls}=fixture();await assert.rejects(()=>c.invite(H,'x@example.invalid','owner'),/Choose editor or viewer/);await assert.rejects(()=>c.acceptInvite('guess'),/Invalid invitation/);assert.equal(calls.length,0);});
test('buddy only sends selected names with explicit permission',async()=>{const {c,calls}=fixture();await assert.rejects(()=>c.askBuddy({householdId:H,prompt:'meal'}),/Confirm sending/);await assert.rejects(()=>c.askBuddy({householdId:H,prompt:'meal',explicitConsent:true,mealContext:{transactions:[]}}),/meal names/);assert.equal(calls.length,0);await c.askBuddy({householdId:H,prompt:'What should we cook?',mealContext:['Pork sinigang'],explicitConsent:true});assert.deepEqual(calls[0][2].body,{household_id:H,prompt:'What should we cook?',meal_context:['Pork sinigang'],consent:true});});
