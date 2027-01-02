/* Mahal shared food pilot v1. Only authenticated meal/pantry/checklist records are sent; no finance sync. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MahalSharedFood=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], pattern=[['oats','adobo','tinola'],['eggrice','monggo','giniling'],['oats','tuna','sinigang'],['eggrice','adobo','monggo'],['oats','tinola','giniling'],['eggrice','sinigang','tuna'],['oats','giniling','adobo']];
const writeRole=r=>r==='owner'||r==='editor';
const emptyPlan=()=>({slots:{},stock:[]});
function weekKey(M,v){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v)))throw Error('Choose a valid week.');const d=new Date(v+'T12:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)throw Error('Choose a valid week.');return M.weekStart(v);}
function strictServings(v){const n=Number(v);if(!Number.isInteger(n)||n<1||n>30)throw Error('Servings must be from 1 to 30.');return n;}
function ingr(i){return {name:i.name,qty:i.qty,unit:i.unit};}
function planOnly(M,w,p){
  if(!p||typeof p!=='object'||!p.slots||typeof p.slots!=='object'||Array.isArray(p.slots)||!Array.isArray(p.stock))throw Error('Invalid shared meal data.');
  const result=emptyPlan();
  for(const [k,m] of Object.entries(p.slots)){if(!/^[0-6]-[0-2]$/.test(k)||!m||!Array.isArray(m.ingredients))throw Error('Invalid meal slot.');result.slots[k]={recipeId:m.recipeId,name:m.name,baseServings:m.baseServings,servings:m.servings,ingredients:m.ingredients.map(ingr)};}
  result.stock=p.stock.map(ingr);
  const sandbox=M.newState();sandbox.meals.weeks[w]=result;M.validate(sandbox);
  return result;
}
function safeRecipes(M,getRecipes){
  const base=M.newState();try{const values=getRecipes();if(!Array.isArray(values)||!values.length)return base.meals.recipes;
    base.meals.recipes=values.map(r=>({id:r.id,name:r.name,servings:r.servings,ingredients:r.ingredients.map(ingr)}));M.validate(base);return base.meals.recipes;
  }catch{return M.newState().meals.recipes;}
}
function generateWeek(M,w,plan,recipes,servings){const p=planOnly(M,w,plan);let filled=0;for(let day=0;day<7;day++)for(let slot=0;slot<3;slot++){
    const key=day+'-'+slot;if(p.slots[key])continue;let r=recipes.find(x=>x.id==='starter-'+pattern[day][slot]);if(!r)r=recipes[(day*2+slot)%recipes.length];if(r){p.slots[key]=M.snapshotRecipe(r,strictServings(servings));filled++;}
  }return {plan:planOnly(M,w,p),filled};}
function previewRows(M,w,p){const isolated=M.newState();isolated.meals.weeks[w]=planOnly(M,w,p);return M.mealNeeds(isolated,w).map(r=>({key:r.key,name:r.name,unit:r.unit,qty:r.qty,have:r.have,need:r.need,checked:false}));}
function stateFrom(M,w,r){
  if(Array.isArray(r))r=r[0];if(!r||typeof r.ok!=='boolean'||r.week!==w||!Number.isSafeInteger(Number(r.version))||Number(r.version)<0||!Array.isArray(r.ingredients))throw Error('Shared meals returned an unexpected response.');
  const plan=planOnly(M,w,r.plan),keys=new Set();
  const ingredients=r.ingredients.map(i=>{const n=String(i.name||'').trim(),u=String(i.unit||'');let key=M.canonical({name:n,unit:u,qty:1}).key;
    if(!n||!M.MEAL_UNITS.includes(u)||u==='g'||u==='mL'||key!==i.key||keys.has(key)||![i.qty,i.have,i.need].every(x=>Number.isSafeInteger(x)&&x>=0)||i.need!==Math.max(0,i.qty-i.have)||typeof i.checked!=='boolean')throw Error('Invalid shared ingredient response.');keys.add(key);return {key,name:n,unit:u,qty:i.qty,have:i.have,need:i.need,checked:i.checked};});
  let planner=null;if(r.planner){if((r.planner.user_id!==null&&typeof r.planner.user_id!=='string')||typeof r.planner.email!=='string'||typeof r.planner.display_name!=='string'||typeof r.planner.planned_at!=='string')throw Error('Invalid planner response.');planner={user_id:r.planner.user_id,email:r.planner.email,display_name:r.planner.display_name,planned_at:r.planner.planned_at};}
  if(Number(r.version)>0&&!planner)throw Error('Shared plan is missing planner attribution.');
  return {ok:r.ok,week:w,version:Number(r.version),plan,ingredients,planner};
}
function model(M,{api,household,user,week,recipes}){
  let w=weekKey(M,week),remote=null,draft=null,dirty=false,conflict=false,available=false,disposed=false,busy=false;
  const guard=()=>{if(disposed)throw Error('Household selection changed.');};
  const editable=()=>writeRole(household.role)&&available&&!busy&&!disposed;
  const assertEditable=()=>{if(!editable())throw Error('Shared meals require online household edit access.');};
  function accept(r){const value=stateFrom(M,w,r);remote=value;available=true;return value;}
  async function load(){guard();if(dirty)throw Error('Keep your draft until you discard it or save it.');busy=true;try{const value=await api.readFood(household.id,w);guard();accept(value);draft=planOnly(M,w,remote.plan);conflict=false;dirty=false;return remote;}catch(e){available=false;throw e;}finally{busy=false;}}
  async function changeWeek(next){guard();if(dirty)throw Error('Save or discard the draft before changing dates.');w=weekKey(M,next);remote=null;draft=null;conflict=false;available=false;return load();}
  function modify(fn){assertEditable();if(conflict)throw Error('Review the latest plan before editing.');const c=planOnly(M,w,draft||remote.plan);fn(c);draft=planOnly(M,w,c);dirty=JSON.stringify(draft)!==JSON.stringify(remote.plan);}
  async function save(displayName){assertEditable();if(!dirty||conflict||!remote)throw Error('No safe draft to save.');busy=true;const p=planOnly(M,w,draft),expected=remote.version;try{const r=await api.saveFoodPlan(household.id,w,expected,p,String(displayName||'').trim().slice(0,80));guard();let v=accept(r);if(!v.ok){conflict=true;return {ok:false};}draft=planOnly(M,w,v.plan);dirty=false;conflict=false;return {ok:true};}catch(e){available=false;throw e;}finally{busy=false;}}
  async function check(key,checked){assertEditable();if(dirty||conflict||!remote)throw Error('Review or save your draft before shopping.');let row=remote.ingredients.find(i=>i.key===key);if(!row||row.need<=0)throw Error('This ingredient is no longer needed.');busy=true;try{let r=await api.checkFood(household.id,w,remote.version,key,!!checked);guard();let v=accept(r);draft=planOnly(M,w,v.plan);dirty=false;conflict=false;return {ok:v.ok};}catch(e){available=false;throw e;}finally{busy=false;}}
  function discard(){guard();if(busy)throw Error('Please wait for the current request.');if(remote)draft=planOnly(M,w,remote.plan);dirty=false;conflict=false;}
  async function reloadKeepDraft(){guard();if(!dirty)return load();busy=true;try{const previous=remote?.version;const r=await api.readFood(household.id,w);guard();let v=accept(r);if(v.version!==previous)conflict=true;return remote;}catch(e){available=false;throw e;}finally{busy=false;}}
  return Object.freeze({get:()=>({week:w,remote,draft,dirty,conflict,available,busy,role:household.role}),editable,load,changeWeek,modify,save,check,discard,reloadKeepDraft,
    async generate(servings){let count=0;modify(c=>{const next=generateWeek(M,w,c,recipes,servings);c.slots=next.plan.slots;count=next.filled;});return count;},
    dispose(){disposed=true;remote=null;draft=null;available=false;dirty=false;conflict=false;}});
}
function mount({container,M,api,household,user,getRecipes,onSessionEnd=()=>{}}){
  if(!container||!M||!api||!household||!user)throw Error('Shared food view needs an authenticated household.');
  const recipes=safeRecipes(M,getRecipes),state=model(M,{api,household,user,week:M.weekStart(),recipes});
  let notice='',err='',working=false,disposed=false,servings=6,details=new Set([0]),displayName=String(user.user_metadata?.full_name||user.user_metadata?.name||String(user.email||'').split('@')[0]||'Household member').trim().slice(0,80),lastFocus=0;
  const el=(tag,text='',cls='')=>{const x=document.createElement(tag);if(text!==''&&text!==null)x.textContent=String(text);if(cls)x.className=cls;return x;};
  const add=(p,...items)=>{for(let n of items)if(n)p.append(n);return p;};
  const btn=(label,fn,disabled=false,cls='')=>{const x=el('button',label,'mahal-account-button '+cls);x.type='button';x.disabled=disabled;x.addEventListener('click',()=>run(fn));return x;};
  const input=(label,type,value)=>{const wrap=el('label',label,'mahal-account-field'),x=el('input');x.type=type;x.value=value;wrap.append(x);return {wrap,x};};
  const select=(label,opts,value)=>{const wrap=el('label',label,'mahal-account-field'),x=el('select');for(let [v,name] of opts){const o=el('option',name);o.value=v;x.append(o);}x.value=value;wrap.append(x);return {wrap,x};};
  const row=(...items)=>add(el('div','','mahal-food-row'),...items);
  const status=(text,cls='mahal-account-muted')=>el('p',text,cls);
  const quant=(n,u)=>M.qtyText(n)+' '+u;
  const canWrite=()=>state.editable()&&!working;
  function askDiscard(){let s=state.get();return !s.dirty||window.confirm('Discard unsaved meal changes? The saved household plan will not change.');}
  function fitnessHandoff(slot){const s=state.get(),m=s.remote?.plan?.slots?.[slot];if(!m||!s.available||s.dirty||s.conflict||s.week!==s.remote.week)throw Error('Save and verify the household plan first.');const day=Number(slot[0]),j=Number(slot[2]),date=M.shiftDay(s.week,day);if(date>M.date())throw Error('This is still a future meal. Review it after eating.');const payload={schema:'mahal.fitness.pending-meal.v1',sourceId:'shared:'+household.id+':'+s.week+':'+slot,date,meal:M.SLOTS[j],name:m.name,servings:m.servings};const key='mahal.fitness.pendingMeal.v1';try{const prior=sessionStorage.getItem(key);if(prior&&JSON.parse(prior)?.sourceId!==payload.sourceId&&!window.confirm('Replace the previous pending meal review? No food has been logged yet.'))return;sessionStorage.setItem(key,JSON.stringify(payload));}catch(e){throw Error('Could not place this meal in private Fitness. Check device session storage.');}location.assign('/financetracker/fitness.html');}
  async function navigate(w){if(!askDiscard())return false;state.discard();await state.changeWeek(w);servings=6;details=new Set([0]);return true;}
  function render(){if(disposed)return;let s=state.get(),r=s.remote,p=s.draft||emptyPlan(),lock=working||s.busy,editable=state.editable()&&!lock&&!s.conflict,mayEdit=writeRole(s.role);
    container.replaceChildren();const top=el('div','','mahal-food-top');
    add(top,el('h3','🥘 Household meals & grocery checklist'),el('p','Shared with '+household.name+' · '+s.role+' · '+(r?'revision '+r.version:'online pilot'),'mahal-account-muted'),status('Only meals, pantry quantities and shopping checks are shared here. Your local budgets, prices, spending and backups remain separate.'));
    const nav=el('div','','mahal-food-nav'),date=input('Week beginning','date',s.week);date.x.disabled=lock;date.x.addEventListener('change',()=>run(async()=>{await navigate(weekKey(M,date.x.value));}));add(nav,btn('‹ Previous',()=>navigate(M.shiftDay(s.week,-7)),lock,'mahal-food-subtle'),date.wrap,btn('Next ›',()=>navigate(M.shiftDay(s.week,7)),lock,'mahal-food-subtle'),btn('This week',()=>navigate(M.weekStart()),lock,'mahal-food-subtle'),btn('Refresh',async()=>{if(s.dirty)await state.reloadKeepDraft();else await state.load();notice='Latest household version loaded.';},lock,'mahal-food-subtle'));
    add(top,nav);add(container,top);
    if(lock)add(container,status('Contacting the household service…'));
    if(err)add(container,status(err,'mahal-account-error'));if(notice)add(container,status(notice,'mahal-account-message'));
    if(!s.available){add(container,status('Shared access is not currently verified. Offline shared editing is unavailable; reconnect and refresh to continue. No automatic upload or merge.'),btn('Retry connection',()=>s.dirty?state.reloadKeepDraft():state.load(),lock));if(!s.dirty)return;}
    if(r?.planner){add(container,status((r.planner.user_id===null?'Previously planned by ':'Planned by ')+(r.planner.display_name||r.planner.email)+' ('+r.planner.email+')'+(r.planner.user_id===null?' · verified at save; account no longer active':'')),status('Your shopping checks do not change the planner name.'));}
    else if(r)add(container,status('No saved plan for this week. An owner or editor can create one.'));
    if(s.conflict){const c=el('div','','mahal-food-conflict');add(c,status('Someone else changed this week. Your draft was not saved and is preserved in this screen. Review the latest saved plan before starting again.','mahal-account-error'),btn('Discard draft and load latest',()=>{if(window.confirm('Discard your unsaved version and use the latest household plan?')){state.discard();notice='Latest saved plan selected.';}},lock));
      const view=el('details');add(view,el('summary','Latest saved meals ('+Object.keys(r?.plan?.slots||{}).length+')'));for(const [k,m] of Object.entries(r?.plan?.slots||{}).sort())add(view,status(days[Number(k[0])]+' · '+M.SLOTS[Number(k[2])]+': '+m.name+' ('+m.servings+')'));add(c,view);add(container,c);}
    if(mayEdit){
      const tool=el('div','','mahal-food-tools');
      add(tool,el('h4','Talos weekly planner'),status('Rule-based local recipe suggestions, not a connected conversational AI. Generate blank meals, edit quantities, then save once; the shared checklist is generated automatically.'));
      const n=input('Default servings','number',servings);n.x.min='1';n.x.max='30';n.x.disabled=!editable;n.x.addEventListener('change',()=>{try{servings=strictServings(n.x.value);}catch(e){err=e.message;render();}});
      const name=input('Planner display name','text',displayName);name.x.maxLength=80;name.x.disabled=!editable;name.x.addEventListener('input',()=>{displayName=name.x.value;});
      add(tool,row(n.wrap,name.wrap),status('Your verified sign-in email remains visible with your display name.'),row(btn('Generate blank meals',async()=>{servings=strictServings(n.x.value);let nFilled=await state.generate(servings);notice=nFilled?nFilled+' meal slots filled. Preview and save your changes.':'All meal slots already have a plan.';},!editable),btn('Apply servings to all',()=>{servings=strictServings(n.x.value);state.modify(c=>{for(const m of Object.values(c.slots))m.servings=servings;});},!editable,'mahal-food-subtle')));
      add(container,tool);
    }
    add(container,status('Log eaten opens private Fitness to choose eater, actual portion and nutrition. Only saved meals on today or past dates can be handed off. No household health data or nutrition is shared.'));
    const grid=el('div','','mahal-food-days');for(let d=0;d<7;d++){const day=el('details','','mahal-food-day');day.open=details.has(d);day.addEventListener('toggle',()=>{if(day.open)details.add(d);else details.delete(d);});
      add(day,el('summary',days[d]+' '+M.shiftDay(s.week,d).slice(5)+' · '+[0,1,2].filter(i=>p.slots[d+'-'+i]).length+'/3 meals'));
      for(let j=0;j<3;j++){const k=d+'-'+j,m=p.slots[k];const opts=[['','No meal planned'],...recipes.map(x=>[x.id,x.name])];if(m&&!recipes.some(x=>x.id===m.recipeId))opts.push([m.recipeId,m.name+' (saved recipe)']);
        if(mayEdit){const recipe=select(M.SLOTS[j],opts,m?.recipeId||''),q=input('Servings','number',m?.servings||servings);q.x.min='1';q.x.max='30';recipe.x.disabled=!editable;q.x.disabled=!editable||!m;recipe.x.addEventListener('change',()=>run(async()=>state.modify(c=>{if(!recipe.x.value)delete c.slots[k];else{let chosen=recipes.find(x=>x.id===recipe.x.value);if(!chosen&&m?.recipeId===recipe.x.value)return;if(!chosen)throw Error('Recipe unavailable.');c.slots[k]=M.snapshotRecipe(chosen,strictServings(q.x.value));}})));q.x.addEventListener('change',()=>run(async()=>state.modify(c=>{if(c.slots[k])c.slots[k].servings=strictServings(q.x.value);})));add(day,row(recipe.wrap,q.wrap));}
        else add(day,status(M.SLOTS[j]+': '+(m?m.name+' · '+m.servings+' servings':'Not planned')));
        if(m)add(day,btn('Log eaten · Personal Fitness',()=>fitnessHandoff(k),lock||!s.available||s.dirty||s.conflict||!r?.plan?.slots?.[k]||M.shiftDay(s.week,d)>M.date(),'mahal-food-subtle'));
      }add(grid,day);}add(container,grid);
    const pantry=el('div','','mahal-food-tools');add(pantry,el('h4','Pantry for this week'),status('Already have ingredients? List them once and the shopping requirement is reduced.'));
    for(const i of p.stock){const k=M.canonical(i).key;add(pantry,row(el('span',i.name+' · '+quant(i.qty,i.unit)),mayEdit?btn('Remove',()=>state.modify(c=>{c.stock=c.stock.filter(x=>M.canonical(x).key!==k);}),!editable,'mahal-food-subtle'):null));}
    if(mayEdit){const n=input('Ingredient','text',''),q=input('Quantity','number',''),u=select('Unit',M.MEAL_UNITS.map(x=>[x,x]),'kg');n.x.maxLength=120;q.x.min='0.001';q.x.step='0.001';for(const f of [n,q,u])f.x.disabled=!editable;
      add(pantry,row(n.wrap,q.wrap,u.wrap),btn('Add / replace pantry quantity',()=>{const name=n.x.value.trim();if(!name)throw Error('Enter an ingredient name.');const v={name,qty:M.qty(q.x.value),unit:u.x.value};const key=M.canonical(v).key;state.modify(c=>{c.stock=c.stock.filter(x=>M.canonical(x).key!==key);c.stock.push(v);});},!editable,'mahal-food-subtle'));}
    add(container,pantry);
    let rows=s.dirty?previewRows(M,s.week,p):(r?.ingredients||[]);if(s.dirty&&r)rows=rows.map(x=>({...x,checked:!!r.ingredients.find(y=>y.key===x.key&&y.need===x.need&&y.checked)}));
    const gc=el('div','','mahal-food-tools mahal-food-grocery');add(gc,el('h4',s.dirty?'Grocery checklist · preview':'Grocery checklist · shared'),status(s.dirty?'Preview only; save the meal plan to publish the combined checklist.':'Quantities combine every planned meal and subtract pantry items. A checked item is a household shopping marker, not a financial record.'));
    const need=rows.filter(x=>x.need>0),checked=need.filter(x=>x.checked);add(gc,status(need.length?(checked.length+' / '+need.length+' needed ingredients checked'):'No ingredients to buy for this plan.'));
    for(const i of rows){const line=el('label','','mahal-food-item'),x=el('input');x.type='checkbox';x.checked=i.checked||i.need===0;x.disabled=!editable||s.dirty||!r||!r.version||i.need===0;const desc=el('span');add(desc,el('strong',i.name+' · '+quant(i.need,i.unit)),status('Total '+quant(i.qty,i.unit)+(i.have?' • Pantry '+quant(i.have,i.unit):'')+(i.need===0?' • Already covered':'')));x.setAttribute('aria-label','Bought '+i.name+' '+quant(i.need,i.unit));x.addEventListener('change',()=>run(async()=>{let out=await state.check(i.key,x.checked);notice=out.ok?'Shopping checklist updated.':'Checklist changed on another device. Latest version loaded; check the item again if needed.';}));add(line,x,desc);add(gc,line);}
    add(container,gc);
    if(mayEdit){add(container,row(btn('Save plan & shared checklist',async()=>{const out=await state.save(displayName);notice=out.ok?'Saved. The family grocery checklist is ready.':'Conflict: your unsaved plan is kept. No overwrite occurred.';},!editable||!s.dirty),btn('Discard unsaved changes',()=>{if(askDiscard()){state.discard();notice='Unsaved changes discarded.';}},lock||!s.dirty,'mahal-food-subtle')));if(s.dirty)add(container,status('Unsaved changes are only in this screen; save before leaving.'));}
  }
  async function run(fn){if(disposed||working)return;working=true;err='';notice='';try{await fn();}catch(e){err=e?.status===401?'Sign-in expired. Please sign in again.':e?.status===403?'You do not have permission to change this household.':(e?.message||'Shared meals request failed.');if(!api.hasSession())onSessionEnd();}finally{working=false;if(!disposed)render();}}
  async function softRefresh(){if(disposed||working||state.get().dirty||document.visibilityState!=='visible'||!container.isConnected||!navigator.onLine)return;const now=Date.now();if(now-lastFocus<12000)return;lastFocus=now;const previous=state.get(),prior=previous.remote?.version;try{await state.load();if(!disposed&&(!previous.available||prior!==state.get().remote?.version)){err='';render();}}catch(e){err=e?.status===401?'Sign-in expired. Please sign in again.':'Could not verify latest household access. Refresh to retry.';if(!api.hasSession())onSessionEnd();if(!disposed)render();}}
  const focus=()=>softRefresh();window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);const timer=setInterval(softRefresh,45000);
  render();run(async()=>{await state.load();});
  return {hasDraft:()=>state.get().dirty,isBusy:()=>working||state.get().busy,destroy(){if(disposed)return;disposed=true;clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);state.dispose();container.replaceChildren();}};
}
return Object.freeze({mount,model,planOnly,stateFrom,generateWeek,previewRows,safeRecipes,weekKey});
});