/* Dependency-injected Supabase-js v2 client. Host the pinned client bundle yourself.
   This library never reads local storage or uploads anything automatically. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.MahalCloud=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ROLE=new Set(['editor','viewer']);
  function id(x){if(typeof x!=='string'||!UUID.test(x))throw new Error('Invalid household or member ID.');return x;}
  function role(x){if(!ROLE.has(x))throw new Error('Choose editor or viewer.');return x;}
  function rev(x){if(!Number.isSafeInteger(x)||x<0)throw new Error('Invalid document revision.');return x;}
  function value(result){if(result.error)throw new Error(result.error.message||'Remote request failed.');return result.data;}
  function first(data){return Array.isArray(data)?data[0]:data;}
  function assertAnonKey(key){
    if(typeof key!=='string'||!key.length||key.startsWith('sb_secret_'))throw new Error('Only a public Supabase key may be used.');
    if(key.split('.').length===3){
      try{let payload=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');const obj=JSON.parse(atob(payload));if(obj.role!=='anon')throw new Error('Invalid public key.');}
      catch{throw new Error('Only a Supabase anon or publishable key may be used.');}
    }else if(!key.startsWith('sb_publishable_'))throw new Error('Invalid publishable key.');
  }
  function create({url,publishableKey,createClient,validateState}){
    if(typeof createClient!=='function'||typeof validateState!=='function')throw new Error('Supabase client and Mahal state validator required.');
    const endpoint=new URL(url);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash)throw new Error('Invalid Supabase HTTPS endpoint.');
    assertAnonKey(publishableKey);
    const client=createClient(endpoint.origin,publishableKey,{auth:{storageKey:'mahal.auth.v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    async function user(){return value(await client.auth.getUser()).user;}
    async function account(){const r=await client.auth.getSession();return value(r).session?.user||null;}
    async function rpc(name,args){return value(await client.rpc(name,args));}
    function checkedState(data){const state=validateState(JSON.parse(JSON.stringify(data)));if(!state||typeof state!=='object'||state.version!==1)throw new Error('Invalid Mahal document.');const text=JSON.stringify(state);if(new TextEncoder().encode(text).length>2*1024*1024)throw new Error('Household state is too large to sync. Export a local backup.');return JSON.parse(text);}
    return Object.freeze({
      async signUp(email,password,redirectTo){return value(await client.auth.signUp({email,password,options:redirectTo?{emailRedirectTo:redirectTo}:{}}));},
      async signIn(email,password){return value(await client.auth.signInWithPassword({email,password}));},
      async signOut(){return value(await client.auth.signOut());},
      async account(){return account();},
      async resetPassword(email,redirectTo){return value(await client.auth.resetPasswordForEmail(email,{redirectTo}));},
      async setPassword(password){return value(await client.auth.updateUser({password}));},
      onAuthChange(listener){return client.auth.onAuthStateChange((event,session)=>listener(event,session?.user||null)).data.subscription;},
      async listHouseholds(){
        const u=await user();if(!u)throw new Error('Sign in first.');
        return value(await client.from('mahal_memberships').select('household_id,role,joined_at,mahal_households(id,name,owner_id,created_at)').eq('user_id',u.id));
      },
      async createHousehold(name){return rpc('mahal_create_household',{p_name:String(name)});},
      async listMembers(h){return value(await client.from('mahal_memberships').select('user_id,role,joined_email,joined_at').eq('household_id',id(h)).order('joined_at'));},
      async invite(h,email,r){return first(await rpc('mahal_invite',{p_household:id(h),p_email:String(email),p_role:role(r)}));},
      async listInvites(h){return rpc('mahal_list_invites',{p_household:id(h)});},
      async revokeInvite(h,i){return rpc('mahal_revoke_invite',{p_household:id(h),p_invite:id(i)});},
      async acceptInvite(code){const c=String(code).trim().toLowerCase();if(!/^[0-9a-f]{64}$/.test(c))throw new Error('Invalid invitation code.');return rpc('mahal_accept_invite',{p_code:c});},
      async setMemberRole(h,u,r){return rpc('mahal_set_member_role',{p_household:id(h),p_member:id(u),p_role:role(r)});},
      async removeMember(h,u){return rpc('mahal_remove_member',{p_household:id(h),p_member:id(u)});},
      async readDocument(h){
        const hh=id(h);
        // A missing document must not be mistaken for access to another tenant.
        const u=await user();if(!u)throw new Error('Sign in first.');
        const m=value(await client.from('mahal_memberships').select('role').eq('household_id',hh).eq('user_id',u.id).maybeSingle());
        if(!m)throw new Error('This household is unavailable.');
        const record=value(await client.from('mahal_documents').select('version,data,updated_at,updated_by').eq('household_id',hh).maybeSingle());
        return record?{...record,version:rev(Number(record.version)),data:checkedState(record.data),role:m.role}:{version:0,data:null,role:m.role};
      },
      async saveDocument({householdId,expectedVersion,state,explicitConsent=false}){
        if(explicitConsent!==true)throw new Error('Confirm uploading this household data first.');
        const p_household=id(householdId),p_expected_version=rev(expectedVersion),p_data=checkedState(state);
        const row=first(await rpc('mahal_save_document',{p_household,p_expected_version,p_data}));
        if(!row||typeof row.ok!=='boolean')throw new Error('Invalid sync response.');
        const version=rev(Number(row.version));
        if(!row.ok)return {ok:false,conflict:true,serverVersion:version};
        return {ok:true,version};
      },
      async audit(h){return value(await client.from('mahal_audit').select('id,actor_id,action,target_id,revision,occurred_at').eq('household_id',id(h)).order('occurred_at',{ascending:false}).limit(100));},
      async askBuddy({householdId,prompt,explicitConsent=false,mealContext=null}){
        if(explicitConsent!==true)throw new Error('Confirm sending the selected prompt/context to the AI first.');
        const h=id(householdId),q=String(prompt).trim();if(!q||q.length>1000)throw new Error('Enter a meal-planning question (max 1,000 characters).');
        if(mealContext!==null&&(!Array.isArray(mealContext)||mealContext.length>21||mealContext.some(x=>typeof x!=='string'||x.length>100)))throw new Error('Choose up to 21 meal names only.');
        return value(await client.functions.invoke('mahal-buddy',{body:{household_id:h,prompt:q,meal_context:mealContext,consent:true}}));
      }
    });
  }
  return {create};
});
