const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),{stripTypeScriptTypes}=require('node:module');
const code=stripTypeScriptTypes(fs.readFileSync(require.resolve('../supabase/functions/mahal-buddy/index.ts'),'utf8'),{mode:'strip'});
const H='deadbeef-0000-4000-8000-000000000001',U='deadbeef-0000-4000-8000-000000000002';
function fixture({enabled=false,role='editor',reserve=true}={}){
  let handler,calls=[];
  const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'mock-public-key',OPENAI_API_KEY:'mock-never-real',MAHAL_AI_MODEL:'mock-model',MAHAL_AI_ENABLED:enabled?'true':'false'};
  const output={reply:'Consider rice and vegetables.',proposals:[{action:'add_grocery',name:'Rice',quantity:1,unit:'kg'}]};
  const fakeFetch=async(url,opts)=>{calls.push([url,opts]);let data;
    if(url.endsWith('/auth/v1/user'))data={id:U,email_confirmed_at:'date'};
    else if(url.includes('mahal_memberships?'))data=role?[{role}]:[];
    else if(url.endsWith('/rpc/mahal_reserve_buddy'))data=reserve;
    else if(url==='https://api.openai.com/v1/responses')data={status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(output)}]}]};
    else throw new Error('Unexpected request '+url);
    return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
  };
  vm.runInNewContext(code,{Deno:{env:{get:k=>env[k]},serve:fn=>handler=fn},fetch:fakeFetch,Response,Request,AbortSignal,TextEncoder,console});
  const req=(body,origin='https://jtflowops.com',auth='Bearer valid.mock.token')=>handler(new Request('https://example.supabase.co/functions/v1/mahal-buddy',{method:'POST',headers:{Origin:origin,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  return {req,calls,output};
}
const valid={household_id:H,prompt:'What should we cook?',meal_context:['Chicken adobo'],consent:true};
test('disabled server makes no provider calls',async()=>{let f=fixture();let r=await f.req(valid);assert.equal(r.status,503);assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>!c[0].includes('openai.com')));});
test('reject foreign origin, missing consent and excessive context',async()=>{let f=fixture();assert.equal((await f.req(valid,'https://evil.invalid')).status,403);assert.equal((await f.req({...valid,consent:false})).status,400);assert.equal((await f.req({...valid,state:{version:1}})).status,400);assert.equal((await f.req({...valid,meal_context:{transactions:[]}})).status,400);assert.equal(f.calls.length,0);});
test('viewer or nonmember cannot call provider',async()=>{for(let role of ['viewer',null]){let f=fixture({enabled:true,role});assert.equal((await f.req(valid)).status,403);assert.equal(f.calls.length,2);}});
test('rate reservation before provider, reject over limit',async()=>{let f=fixture({enabled:true,reserve:false});assert.equal((await f.req(valid)).status,429);assert.equal(f.calls.length,3);});
test('mock model gets only selected context, response is draft, no DB write',async()=>{let f=fixture({enabled:true});let r=await f.req(valid);assert.equal(r.status,200);assert.deepEqual(await r.json(),f.output);assert.equal(f.calls.length,4);const [url,opts]=f.calls[3];assert.equal(url,'https://api.openai.com/v1/responses');const body=JSON.parse(opts.body);assert.equal(body.store,false);assert.deepEqual(JSON.parse(body.input[1].content),{question:valid.prompt,selected_meals:valid.meal_context});assert.ok(f.calls.every(c=>!c[0].includes('mahal_documents')));});
