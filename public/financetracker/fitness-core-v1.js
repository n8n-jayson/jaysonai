/* Mahal Fitness local-only v1. No network, financial storage, auth, or automatic health tracking. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MahalFitness=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const INDEX='mahal.fitness.index.v1',PREFIX='mahal.fitness.profile.v1.',SCHEMA='mahal.fitness.plan.v1',PENDING='mahal.fitness.pendingMeal.v1',PENDING_SCHEMA='mahal.fitness.pending-meal.v1',MEALS=['Breakfast','Lunch','Dinner','Snack'],UNITS=['g','kg','pcs','mL','L','scoop'],METRICS=['calories','protein','carbs','fat'],TARGETS=['steps',...METRICS];
const clone=x=>JSON.parse(JSON.stringify(x)),fail=m=>{throw Error(m)},norm=s=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('en'),round=n=>Math.round((n+Number.EPSILON)*10)/10;
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
function date(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail('Choose a valid date.');const d=new Date(v+'T12:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)fail('Choose a valid date.');return v;}
function shift(d,n){date(d);let x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
function weekStart(d=today()){date(d);let x=new Date(d+'T12:00:00Z');return shift(d,-((x.getUTCDay()+6)%7));}
function week(v){date(v);if(weekStart(v)!==v)fail('Plan week must be a Monday.');return v;}
function str(v,max,required=true){if(typeof v!=='string')fail('Expected text.');v=v.trim();if(v.length>max||required&&!v)fail('Enter text within '+max+' characters.');return v;}
function num(v,min,max,dp=1){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||Math.abs(v*Math.pow(10,dp)-Math.round(v*Math.pow(10,dp)))>1e-6)fail('Enter a valid value from '+min+' to '+max+' (up to '+dp+' decimals).');return v;}
function fromInput(v,min,max,dp=1,optional=false){if(v===''||v==null){if(optional)return null;fail('Enter a value.');}if(!/^\d+(?:\.\d+)?$/.test(String(v)))fail('Enter a valid number.');return num(Number(v),min,max,dp);}
function id(){if(typeof crypto!=='undefined'&&crypto.randomUUID)return crypto.randomUUID();if(typeof crypto!=='undefined'&&crypto.getRandomValues){const a=crypto.getRandomValues(new Uint8Array(16));return 'id-'+Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');}return 'id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{12,80}$/.test(v);
function cleanIngredient(i){if(!i||!UNITS.includes(i.unit))fail('Use ingredient units g, kg, pcs, mL, L or scoop.');return {name:str(i.name,120),quantity:num(i.quantity,.001,100000,3),unit:i.unit};}
function ingredientKey(i){return JSON.stringify([norm(i.name),i.unit==='kg'||i.unit==='g'?'g':i.unit==='L'||i.unit==='mL'?'mL':i.unit]);}
function macros(m){let out={};for(const k of METRICS)out[k]=num(m[k],0,k==='calories'?10000:1000,1);return out;}
function cleanMeal(m){if(!m||!MEALS.includes(m.meal))fail('Choose Breakfast, Lunch, Dinner or Snack.');const out={meal:m.meal,name:str(m.name,120),servings:num(m.servings,.1,30,2),...macros(m),notes:str(m.notes??'',500,false)};
  if(m.ingredients!==undefined){if(!Array.isArray(m.ingredients)||m.ingredients.length>40)fail('At most 40 ingredients per meal.');out.ingredients=m.ingredients.map(cleanIngredient);const keys=new Set();for(const i of out.ingredients){const k=ingredientKey(i);if(keys.has(k))fail('Combine duplicate ingredients for '+out.name+'.');keys.add(k);}}else out.ingredients=[];
  return out;
}
const mealKey=m=>JSON.stringify([m.meal,norm(m.name)]);
function cleanPlan(p,{allowEmpty=true}={}){if(!p||p.schema!==SCHEMA)fail('Use the Mahal Fitness v1 plan schema.');const w=week(p.week),label=str(p.label??'',120,false);if(!Array.isArray(p.days)||p.days.length>7)fail('Plan may contain up to seven dates.');let seen=new Set(),count=0;
  const days=p.days.map(d=>{let key=date(d.date);if(key<w||key>shift(w,6)||seen.has(key))fail('Every plan date must be unique and inside the stated week.');seen.add(key);if(!Array.isArray(d.meals)||d.meals.length>12)fail('At most 12 planned meals per day.');let meals=d.meals.map(cleanMeal),keys=new Set();for(const m of meals){const k=mealKey(m);if(keys.has(k))fail('Combine duplicate meal entries on '+key+' by adjusting servings.');keys.add(k);}count+=meals.length;return {date:key,meals};}).filter(d=>d.meals.length).sort((a,b)=>a.date.localeCompare(b.date));
  if(!allowEmpty&&!count)fail('Import must contain at least one planned meal.');return {schema:SCHEMA,week:w,label,days};}
function parsePlan(s){if(typeof s!=='string'||s.length>200000)fail('Plan JSON must be under 200,000 characters.');let p;try{p=JSON.parse(s);}catch{fail('This is not a valid JSON meal plan.');}return cleanPlan(p,{allowEmpty:false});}
function blankPlan(w){return {schema:SCHEMA,week:week(w),label:'',days:[]};}
function total(meals){const out={calories:0,protein:0,carbs:0,fat:0};for(const m of meals)for(const k of METRICS)out[k]+=m[k]*m.servings;for(const k of METRICS)out[k]=round(out[k]);return out;}
function planMeals(p,d){return p?.days.find(x=>x.date===d)?.meals||[];}
function planTotal(p){return total(p?.days.flatMap(d=>d.meals)||[]);}
function shopping(p){if(!p)return[];p=cleanPlan(p);const map=new Map();for(const day of p.days)for(const m of day.meals)for(const i of m.ingredients){const k=ingredientKey(i),u=JSON.parse(k)[1],factor=(i.unit==='kg'||i.unit==='L'?1000:1),scaled=Math.round(i.quantity*factor*m.servings*1000)/1000;let row=map.get(k)||{key:k,name:i.name,baseUnit:u,baseQuantity:0};row.baseQuantity+=scaled;map.set(k,row);}
  return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.baseUnit.localeCompare(b.baseUnit)).map(r=>{let q=Math.round(r.baseQuantity*1000)/1000,u=r.baseUnit;r.baseQuantity=q;if((u==='g'||u==='mL')&&q>=1000){u=u==='g'?'kg':'L';q=Math.round(q/1000*1000000)/1000000;}return {...r,quantity:q,unit:u};});}
function shoppingText(p,checks={}){return (p?.label?p.label+'\n':'')+'Fitness shopping week '+(p?.week||'')+'\n'+shopping(p).map(r=>(checks[r.key]===r.baseQuantity?'[x] ':'[ ] ')+r.name+' — '+r.quantity+' '+r.unit).join('\n');}
function emptyState(){return {version:1,targets:{steps:null,calories:null,protein:null,carbs:null,fat:null},steps:{},weights:{},food:[],workouts:[],plans:{},checks:{}};}
function cleanFood(f){if(!validId(f.id))fail('Invalid food record ID.');const d=date(f.date),m=cleanMeal({...f,ingredients:[]});let out={id:f.id,date:d,meal:m.meal,name:m.name,servings:m.servings,...macros(m),notes:m.notes};if(f.sourceRef!=null)out.sourceRef=str(f.sourceRef,350);return out;}
function cleanWorkout(x){if(!validId(x.id))fail('Invalid workout ID.');let out={id:x.id,date:date(x.date),exercise:str(x.exercise,120),sets:x.sets==null?null:num(x.sets,1,100,0),reps:x.reps==null?null:num(x.reps,1,1000,0),weight:x.weight==null?null:num(x.weight,0,1500,2),duration:x.duration==null?null:num(x.duration,1,1440,0),notes:str(x.notes??'',500,false)};
  if((out.sets==null)!==(out.reps==null))fail('Enter both sets and reps, or leave both blank.');if(out.sets==null&&out.duration==null)fail('Enter sets/reps or duration.');return out;}
function sameFood(a,b){return a.date===b.date&&a.meal===b.meal&&norm(a.name)===norm(b.name);}
function validate(s){if(!s||s.version!==1||!s.targets||!s.steps||!s.weights||!Array.isArray(s.food)||!Array.isArray(s.workouts)||!s.plans||!s.checks)fail('Fitness data format is invalid.');
  const out=emptyState();
  for(const k of TARGETS){const v=s.targets[k];out.targets[k]=v==null?null:num(v,1,k==='steps'?200000:k==='calories'?15000:1500,k==='steps'?0:1);}
  for(const [d,v] of Object.entries(s.steps)){date(d);out.steps[d]=num(v,0,200000,0);}
  for(const [d,v] of Object.entries(s.weights)){date(d);out.weights[d]=num(v,1,1000,2);}
  const ids=new Set(),refs=new Set(),keys=new Set();
  if(s.food.length>20000||s.workouts.length>20000||Object.keys(s.plans).length>520)fail('Fitness storage limit reached.');
  for(const f of s.food){let x=cleanFood(f),k=JSON.stringify([x.date,x.meal,norm(x.name)]);if(ids.has(x.id)||keys.has(k)||x.sourceRef&&refs.has(x.sourceRef))fail('Duplicate food entry.');ids.add(x.id);keys.add(k);if(x.sourceRef)refs.add(x.sourceRef);out.food.push(x);}
  for(const x of s.workouts){let v=cleanWorkout(x);if(ids.has(v.id))fail('Duplicate workout entry.');ids.add(v.id);out.workouts.push(v);}
  for(const [w,p] of Object.entries(s.plans)){const v=cleanPlan(p);if(w!==v.week)fail('Plan week mismatch.');out.plans[w]=v;const check=s.checks[w]||{},valid=Object.create(null);for(const r of shopping(v))if(check[r.key]===r.baseQuantity)valid[r.key]=r.baseQuantity;out.checks[w]=valid;}
  return out;}
function savePlan(s,p){const clean=cleanPlan(p),w=clean.week,prior=s.plans[w];if(prior&&JSON.stringify(prior)===JSON.stringify(clean))return false;s.plans[w]=clean;let checks=s.checks[w]||{};s.checks[w]=Object.fromEntries(shopping(clean).filter(r=>checks[r.key]===r.baseQuantity).map(r=>[r.key,r.baseQuantity]));return true;}
function putMeal(s,w,d,m,editing=null){let p=clone(s.plans[w]||blankPlan(w));date(d);if(d<w||d>shift(w,6))fail('Date is outside the selected week.');if(editing){let old=p.days.find(x=>x.date===editing.date);if(old)old.meals=old.meals.filter(x=>mealKey(x)!==editing.key);}
  let day=p.days.find(x=>x.date===d);if(!day){day={date:d,meals:[]};p.days.push(day);}let next=cleanMeal(m);if(day.meals.some(x=>mealKey(x)===mealKey(next)))fail('This meal already exists; edit its servings instead.');day.meals.push(next);return savePlan(s,p);}
function removeMeal(s,w,d,k){if(!s.plans[w])return;let p=clone(s.plans[w]),day=p.days.find(x=>x.date===d);if(day)day.meals=day.meals.filter(x=>mealKey(x)!==k);savePlan(s,p);}
function checkShopping(s,w,k,value){const r=shopping(s.plans[w]).find(x=>x.key===k);if(!r)fail('Ingredient no longer exists.');const checks=s.checks[w]||(s.checks[w]={});if(value===true)checks[k]=r.baseQuantity;else delete checks[k];}
function planSource(w,d,m){return 'fitness:'+JSON.stringify([w,d,m.meal,norm(m.name)]);}
function pendingMeal(p){if(!p||p.schema!==PENDING_SCHEMA)fail('Unsupported meal handoff.');const d=date(p.date);if(d>today())fail('This is a future planned meal. Log it only after eating.');if(!MEALS.includes(p.meal))fail('Choose a meal type.');let out={schema:PENDING_SCHEMA,sourceId:str(p.sourceId,300),date:d,meal:p.meal,name:str(p.name,120),servings:num(p.servings,.1,30,2)};return out;}
function consumePlannedMeal(s,p,actual,confirmed){if(confirmed!==true)fail('Confirm the eater, actual portion and nutrition before logging.');let v=pendingMeal(p);return putFood(s,{date:v.date,meal:v.meal,name:v.name,servings:actual.servings,...macros(actual),notes:actual.notes??'',sourceRef:v.sourceId});}
function putFood(s,f,editing=null){let x=cleanFood({...f,id:editing||f.id||id()});if(x.date>today())fail('Log consumed food only on today or a past date.');if(s.food.some(a=>a.id!==editing&&(sameFood(a,x)||x.sourceRef&&a.sourceRef===x.sourceRef)))fail('Food is already logged for this meal. Edit its servings to avoid double counting.');if(editing&&!s.food.some(a=>a.id===editing))fail('Food entry no longer exists.');s.food=editing?s.food.map(a=>a.id===editing?x:a):[...s.food,x];return x;}
function putWorkout(s,w,editing=null){let x=cleanWorkout({...w,id:editing||w.id||id()});if(x.date>today())fail('Log completed workouts only on today or a past date.');if(editing&&!s.workouts.some(a=>a.id===editing))fail('Workout entry no longer exists.');s.workouts=editing?s.workouts.map(a=>a.id===editing?x:a):[...s.workouts,x];return x;}
function weightTrend(s,d=today(),n=30){date(d);return Object.entries(s.weights).filter(([k])=>k<=d).sort((a,b)=>a[0].localeCompare(b[0])).slice(-n).map(([date,kg])=>({date,kg}));}
function stash(storage){
 const read=(key,fallback)=>{let raw=storage.getItem(key);if(raw===null)return fallback;try{return JSON.parse(raw);}catch{fail('Could not read this local Fitness profile. Nothing was overwritten.');}};
 function index(){let x=read(INDEX,{version:1,active:null,profiles:[]});if(!x||x.version!==1||!Array.isArray(x.profiles)||x.profiles.length>30)fail('Invalid Fitness profile index.');const ids=new Set();let profiles=x.profiles.map(p=>{if(!validId(p.id)||ids.has(p.id))fail('Invalid Fitness profile.');ids.add(p.id);return {id:p.id,name:str(p.name,80)};});if(x.active!==null&&!profiles.some(p=>p.id===x.active))fail('Selected Fitness profile is unavailable.');return {version:1,active:x.active,profiles};}
 const writeIndex=x=>storage.setItem(INDEX,JSON.stringify(x));
 function load(profile){let x=index();if(!x.profiles.some(p=>p.id===profile))fail('Select a Fitness profile.');let data=read(PREFIX+profile,null);if(data===null)fail('Profile records are missing; no data was overwritten.');return validate(data);}
 function save(profile,s){let x=index();if(!x.profiles.some(p=>p.id===profile))fail('Select a Fitness profile.');let data=validate(s);storage.setItem(PREFIX+profile,JSON.stringify(data));return data;}
 function create(name){name=str(name,80);let x=index();if(x.profiles.length>=30)fail('Profile limit reached.');if(x.profiles.some(p=>norm(p.name)===norm(name)))fail('A profile with this name exists.');let p={id:id(),name};storage.setItem(PREFIX+p.id,JSON.stringify(emptyState()));x.profiles.push(p);x.active=p.id;writeIndex(x);return p.id;}
 function select(profile){let x=index();if(!x.profiles.some(p=>p.id===profile))fail('Profile not found.');load(profile);x.active=profile;writeIndex(x);}
 function rename(profile,name){name=str(name,80);let x=index();if(x.profiles.some(p=>p.id!==profile&&norm(p.name)===norm(name)))fail('A profile with this name exists.');const p=x.profiles.find(p=>p.id===profile);if(!p)fail('Profile not found.');p.name=name;writeIndex(x);}
 return {index,load,save,create,select,rename};}
return {INDEX,PREFIX,SCHEMA,PENDING,PENDING_SCHEMA,MEALS,UNITS,METRICS,TARGETS,clone,round,norm,today,date,shift,weekStart,week,str,num,fromInput,cleanIngredient,ingredientKey,cleanMeal,mealKey,cleanPlan,parsePlan,blankPlan,total,planMeals,planTotal,shopping,shoppingText,emptyState,validate,savePlan,putMeal,removeMeal,checkShopping,planSource,pendingMeal,consumePlannedMeal,putFood,putWorkout,weightTrend,stash};
});