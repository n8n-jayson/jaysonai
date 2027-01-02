const {makeApi}=require('../mahal-account-ui.js'), test=require('node:test'),assert=require('node:assert/strict');
const H='deadbeef-0000-4000-8000-000000000001',U='deadbeef-0000-4000-8000-000000000002';
function fixture(role='editor'){
 let mem=new Map(),calls=[],conflict=false;
 const storage={getItem:k=>mem.get(k)||null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
 const fetcher=async(url,opts)=>{calls.push({url,opts});let data,status=200;
  if(url.includes('/auth/v1/token?'))data={access_token:'mock.token.valid',refresh_token:'mockrefresh',expires_at:Math.floor(Date.now()/1000)+600};
  else if(url.endsWith('/auth/v1/user'))data={id:U,email:'fictional@example.invalid',email_confirmed_at:'date'};
  else if(url.endsWith('/auth/v1/logout'))data={};
  else if(url.includes('/mahal_memberships?'))data=role?[{role,household_id:H,mahal_households:{id:H,name:'Fictional'}}]:[];
  else if(url.includes('/mahal_documents?'))data=[{version:2,data:{version:1,fictional:true},updated_at:'date'}];
  else if(url.endsWith('/mahal_save_document')){if(role==='viewer'){status=403;data={message:'denied'};}else data=conflict?[{ok:false,version:4}]:[{ok:true,version:3}];}
  else throw Error('Unexpected test fetch');
  return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 };
 const api=makeApi({url:'https://example.supabase.co',publishableKey:'sb_publishable_fake',redirectTo:'https://jtflowops.com/financetracker/',storage,fetcher,validateState:s=>{if(s.version!==1)throw Error('invalid');return s;}});
 return {api,calls,mem,setConflict:()=>conflict=true};
}
test('disabled construction cannot upload or query',()=>{const {api,calls,mem}=fixture();assert.equal(api.hasSession(),false);assert.equal(calls.length,0);assert.equal(mem.size,0);});
test('sign in uses verified email user, tab session only, signout clears',async()=>{const {api,calls,mem}=fixture();await api.signIn('fictional@example.invalid','password');assert.equal(api.hasSession(),true);assert.equal(mem.size,1);assert.ok(!JSON.stringify([...mem.entries()]).includes('password'));assert.equal(calls[1].opts.headers.Authorization,'Bearer mock.token.valid');await api.signOut();assert.equal(api.hasSession(),false);assert.equal(mem.size,0);});
test('private read requires member and cannot upload',async()=>{const {api,calls}=fixture(null);await api.signIn('fictional@example.invalid','password');await assert.rejects(()=>api.readDocument(H),/unavailable/);assert.equal(calls.filter(c=>c.url.includes('mahal_documents')).length,0);});
test('consent and CAS no retry',async()=>{const {api,calls,setConflict}=fixture();await api.signIn('fictional@example.invalid','password');const d=await api.readDocument(H);assert.equal(d.version,2);await assert.rejects(()=>api.saveDocument(H,d.version,d.data,false),/Confirm uploading/);setConflict();const r=await api.saveDocument(H,d.version,d.data,true);assert.deepEqual(r,{ok:false,conflict:true,serverVersion:4});assert.equal(calls.filter(c=>c.url.endsWith('mahal_save_document')).length,1);assert.equal(JSON.parse(calls.at(-1).opts.body).p_expected_version,2);});
test('viewer sees cloud data but backend denial on attempted save is respected',async()=>{const {api}=fixture('viewer');await api.signIn('fictional@example.invalid','password');let d=await api.readDocument(H);assert.equal(d.role,'viewer');await assert.rejects(()=>api.saveDocument(H,d.version,d.data,true),/not permitted/);});
test('session key rejects private service-role keys',()=>{assert.throws(()=>makeApi({url:'https://example.supabase.co',publishableKey:'sb_secret_not_allowed',redirectTo:'https://jtflowops.com/financetracker/',validateState:x=>x}),/anon\/publishable/);});
