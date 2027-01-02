/* Run with node --test mahal-backend/tests/fitness-core.test.cjs */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const F=require('../../public/financetracker/fitness-core-v1.js');
const week='2027-01-04',d='2027-01-04',prior=F.shift(F.today(),-1),slots=['Breakfast','Lunch','Dinner','Snack'];
const m=(name='Chicken',meal='Lunch')=>({meal,name,servings:2,calories:100,protein:20,carbs:10,fat:3,notes:'Label-based estimate',ingredients:[{name:'Chicken (raw)',quantity:150,unit:'g'},{name:'Rice (dry)',quantity:.05,unit:'kg'}]});
const sample=()=>({schema:F.SCHEMA,week,label:'Test week',days:[{date:d,meals:[m()]}]});
test('import validates strict week, dates, macros, duplicate meals and ingredients',()=>{
  assert.equal(F.parsePlan(JSON.stringify(sample())).week,week);
  let x=sample();x.days.push({date:d,meals:[m('Other')]});assert.throws(()=>F.parsePlan(JSON.stringify(x)),/unique/);
  x=sample();x.days[0].meals.push(m());assert.throws(()=>F.parsePlan(JSON.stringify(x)),/duplicate/);
  x=sample();x.days[0].meals[0].protein='20';assert.throws(()=>F.parsePlan(JSON.stringify(x)),/valid value/);
  x=sample();x.days[0].date='2027-01-11';assert.throws(()=>F.parsePlan(JSON.stringify(x)),/inside/);
  x=sample();x.days[0].meals[0].ingredients.push({name:' chicken (raw) ',quantity:.1,unit:'kg'});assert.throws(()=>F.parsePlan(JSON.stringify(x)),/duplicate ingredients/);
});
test('plan and actual consumption separate; repeated import idempotent and grocery quantities aggregate',()=>{
  let s=F.emptyState(),p=sample();p.days.push({date:'2027-01-05',meals:[{...m('Chicken rice'),servings:1,ingredients:[{name:'Chicken (raw)',quantity:.15,unit:'kg'},{name:'Rice (dry)',quantity:50,unit:'g'}]}]});
  assert.equal(F.savePlan(s,p),true);assert.equal(F.savePlan(s,p),false);assert.equal(s.food.length,0);assert.equal(F.planTotal(s.plans[week]).calories,300);
  let rows=F.shopping(s.plans[week]);assert.equal(rows.length,2);assert.equal(rows.find(r=>r.name.includes('Chicken')).baseQuantity,450);assert.equal(rows.find(r=>r.name.includes('Rice')).baseQuantity,150);
});
test('editing plan quantities invalidates shopping checks, unchanged ingredient checks retained',()=>{
  let s=F.emptyState();F.savePlan(s,sample());let rows=F.shopping(s.plans[week]);for(const r of rows)F.checkShopping(s,week,r.key,true);
  let p=sample();p.days[0].meals[0].ingredients[0].quantity=200;F.savePlan(s,p);
  assert.equal(Object.keys(s.checks[week]).length,1);
  assert.ok(F.shoppingText(s.plans[week],s.checks[week]).includes('[x] Rice'));
  F.removeMeal(s,week,d,F.mealKey(m()));assert.equal(F.shopping(s.plans[week]).length,0);assert.equal(s.food.length,0);
});
test('consuming requires explicit confirmation, actual portion, per-eater idempotency and editable quantity',()=>{
  let a=F.emptyState(),b=F.emptyState(),payload={schema:F.PENDING_SCHEMA,sourceId:'fixture:week:slot',date:prior,meal:'Lunch',name:'Chicken',servings:4};
  let actual={servings:.5,calories:100,protein:20,carbs:10,fat:3,notes:'From package'};
  assert.throws(()=>F.consumePlannedMeal(a,payload,actual,false),/Confirm/);F.consumePlannedMeal(a,payload,actual,true);F.consumePlannedMeal(b,payload,{...actual,servings:1},true);
  assert.equal(F.total(a.food).calories,50);assert.equal(F.total(b.food).protein,20);
  assert.throws(()=>F.consumePlannedMeal(a,payload,actual,true),/already logged/);
  let id=a.food[0].id;F.putFood(a,{...a.food[0],servings:1.5},id);assert.equal(F.total(a.food).calories,150);assert.equal(a.food.length,1);
  a.food=a.food.filter(x=>x.id!==id);assert.equal(F.total(a.food).calories,0);F.consumePlannedMeal(a,payload,actual,true);assert.equal(a.food.length,1);
});
test('future meal cannot become consumed food; unknown macros blocked',()=>{
  const payload={schema:F.PENDING_SCHEMA,sourceId:'fixture:future',date:F.shift(F.today(),1),meal:'Dinner',name:'Rice',servings:1};
  assert.throws(()=>F.pendingMeal(payload),/future/);
  payload.date=prior;assert.throws(()=>F.consumePlannedMeal(F.emptyState(),payload,{servings:1,calories:99,protein:null,carbs:3,fat:2},true),/valid value/);
});
test('profiles use isolated Fitness keys; validation protects records, targets default blank',()=>{
  const map=new Map(),storage={getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>map.set(k,v)},store=F.stash(storage);map.set('mahal.finance.v1','PRIVATE');
  const a=store.create('A'),b=store.create('B');let x=store.load(a);assert.ok(Object.values(x.targets).every(v=>v===null));
  x.steps[prior]=4500;x.weights[prior]=80.5;store.save(a,x);assert.equal(store.load(b).steps[prior],undefined);assert.equal(map.get('mahal.finance.v1'),'PRIVATE');assert.equal(store.load(a).weights[prior],80.5);
  const keys=[...map.keys()].filter(k=>k!=='mahal.finance.v1');assert.ok(keys.every(k=>k===F.INDEX||k.startsWith(F.PREFIX)));assert.throws(()=>store.create(' a '),/exists/);
});
test('manual workouts can edit and remove; dates/weight trend validation',()=>{
  let s=F.emptyState(),x=F.putWorkout(s,{date:prior,exercise:'Dumbbell row',sets:3,reps:12,weight:15,duration:null,notes:''});
  F.putWorkout(s,{...x,sets:4},x.id);assert.equal(s.workouts.length,1);assert.equal(s.workouts[0].sets,4);
  assert.throws(()=>F.putWorkout(s,{date:prior,exercise:'Test',sets:2,reps:null,weight:null,duration:null,notes:''}),/sets and reps/);
  s.weights[F.shift(prior,-1)]=82;s.weights[prior]=81;assert.equal(F.weightTrend(s).at(-1).kg,81);
});
