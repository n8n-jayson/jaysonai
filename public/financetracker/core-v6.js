(function (root, factory) {
  const api=factory(); if(typeof module==="object"&&module.exports) module.exports=api; else root.Mahal=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const VERSION=1, KEY="mahal.finance.v1";
const LIMIT=999999999999; // cents, bounded for reliable arithmetic
const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
const month=()=>date().slice(0,7);
const uid=()=>globalThis.crypto?.randomUUID?.()||`m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const newState=()=>({version:VERSION,grocery:{budget:null,store:"",items:[]},transactions:[],pots:[],monthlyLimits:{},lastPlan:[],cash:{opening:0,moves:[]},bills:[],appearance:{theme:"sage",textSize:"normal",mode:"light"},meals:newMeals()});
function amt(value,allowZero=false){if(value===""||value===null||value===undefined)throw Error("Enter an amount.");let s=String(value).trim();if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error("Enter a valid peso amount (up to two decimal places).");let [whole,dec=""]=s.split(".");let n=Number(whole)*100+Number(dec.padEnd(2,"0"));if(!Number.isSafeInteger(n)||n>LIMIT||(!allowZero&&n===0))throw Error("Enter an amount greater than zero and within range.");return n;}
function qty(value){let s=String(value).trim();if(!/^\d+(?:\.\d{1,3})?$/.test(s)||Number(s)<=0||Number(s)>100000)throw Error("Enter a quantity greater than zero (up to 3 decimals).");return Math.round(Number(s)*1000);}
function lineTotal(quantity,price){if(quantity==null||price==null)return null;let cents=Number((BigInt(quantity)*BigInt(price)+500n)/1000n);if(!Number.isSafeInteger(cents)||cents>LIMIT)throw Error("Item total is too large.");return cents;}
const money=n=>new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP",minimumFractionDigits:2}).format(n/100);
const decimal=n=>n==null?"":(n/100).toFixed(2);
const qtyText=n=>n==null?"":String(n/1000);
const sum=(a)=>a.reduce((s,n)=>s+n,0);
function groceryTotals(state){let items=state.grocery.items, bought=items.filter(i=>i.actual!==null);return {planned:sum(items.map(i=>lineTotal(i.planQty,i.planPrice)||0)),plannedKnown:items.filter(i=>i.planPrice!==null).length,actual:sum(bought.map(i=>lineTotal(i.actual.qty,i.actual.price))),bought:bought.length,count:items.length};}
function potBalance(p){return p.opening+sum(p.moves.map(m=>m.kind==="deposit"?m.amount:-m.amount));}
function monthly(state,period){let tx=state.transactions.filter(t=>t.date.startsWith(period+"-")), inc=sum(tx.filter(t=>t.kind==="income").map(t=>t.amount)), exp=sum(tx.filter(t=>t.kind==="expense").map(t=>t.amount)), moves=state.pots.flatMap(p=>p.moves).filter(m=>m.date.startsWith(period+"-")), dep=sum(moves.filter(m=>m.kind==="deposit").map(m=>m.amount)), wd=sum(moves.filter(m=>m.kind==="withdraw").map(m=>m.amount));return {income:inc,spent:exp,deposited:dep,withdrawn:wd,netSaved:dep-wd,cashFlow:inc-exp-dep+wd,totalSavings:sum(state.pots.map(potBalance)),transactions:tx};}
function checkout(state,{store,when,cash=false,id=uid()}){let items=state.grocery.items.filter(i=>i.actual!==null);if(!items.length)throw Error("Price at least one item first.");let cents=sum(items.map(i=>lineTotal(i.actual.qty,i.actual.price)));let tx={id,kind:"expense",date:when,name:store||"Grocery trip",category:"Groceries",amount:cents,cash,items:items.map(i=>({name:i.name,unit:i.unit,qty:i.actual.qty,price:i.actual.price,...(i.mealWeek?{mealWeek:i.mealWeek}:{})}))};state.lastPlan=items.map(i=>({name:i.name,unit:i.unit,planQty:i.actual.qty,planPrice:i.actual.price}));state.transactions.push(tx);state.grocery.items=state.grocery.items.filter(i=>i.actual===null);return tx;}
function move(p,kind,amount,date,note="",id=uid()){if(kind!=="deposit"&&kind!=="withdraw")throw Error("Invalid transfer type.");if(!Number.isSafeInteger(amount)||amount<=0||amount>LIMIT)throw Error("Invalid transfer amount.");if(kind==="withdraw"&&amount>potBalance(p))throw Error("Not enough tracked savings for that withdrawal.");p.moves.push({id,kind,amount,date,note});}
const isMoney=v=>Number.isSafeInteger(v)&&v>=0&&v<=LIMIT;
const isQty=v=>Number.isSafeInteger(v)&&v>0&&v<=100000000;
const isText=(v,max=250)=>typeof v==="string"&&v.length<=max;
const isDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const isMonth=v=>typeof v==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
function assert(cond,msg="Invalid backup file."){if(!cond)throw Error(msg);}
function cashBalance(s,until=date()){return s.cash.opening+sum(s.cash.moves.filter(m=>m.date<=until).map(m=>m.kind==="in"?m.amount:-m.amount))+sum(s.transactions.filter(t=>t.cash===true&&t.date<=until).map(t=>t.kind==="income"?t.amount:-t.amount));}
function billDue(b,period){const [y,m]=period.split("-").map(Number);return period+"-"+String(Math.min(b.day,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,"0");}
function billRows(s,period){return s.bills.filter(b=>((b.start<=period&&(!b.end||period<b.end))||s.transactions.some(t=>t.billId===b.id&&t.billMonth===period))).map(b=>({bill:b,due:billDue(b,period),payment:s.transactions.find(t=>t.billId===b.id&&t.billMonth===period)||null})).sort((a,b)=>a.due.localeCompare(b.due)||a.bill.name.localeCompare(b.bill.name));}
function billTotals(s,period){let rows=billRows(s,period);return {planned:sum(rows.map(r=>r.bill.amount)),paid:sum(rows.filter(r=>r.payment).map(r=>r.payment.amount)),remaining:sum(rows.filter(r=>!r.payment).map(r=>r.bill.amount)),count:rows.length,paidCount:rows.filter(r=>r.payment).length};}
function payBill(s,id,period,amount,when,cash=false){let r=billRows(s,period).find(r=>r.bill.id===id);if(!r||r.payment)throw Error("This bill is not pending for that month.");if(!isMoney(amount)||amount<=0||!isDate(when))throw Error("Enter a valid payment amount and date.");let t={id:uid(),kind:"expense",date:when,name:r.bill.name,category:r.bill.category,amount,cash,billId:id,billMonth:period};s.transactions.push(t);return t;}
const MEAL_UNITS=["pcs","kg","g","L","mL","pack","box","tray","bottle","bag","cup","tbsp","tsp","other"];
const SLOTS=["Breakfast","Lunch","Dinner"];
function shiftDay(d,n){let x=new Date(d+"T12:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
function weekStart(d=date()){let x=new Date(d+"T12:00:00Z");return shiftDay(d,-((x.getUTCDay()+6)%7));}
const nameKey=n=>n.trim().replace(/\s+/g," ").toLocaleLowerCase("en");
function canonical(i,q=i.qty){let u=i.unit,qty=q;if(u==="g"){u="kg";qty=Math.ceil(q/1000)}if(u==="mL"){u="L";qty=Math.ceil(q/1000)}return {name:i.name.trim(),unit:u,qty,key:JSON.stringify([nameKey(i.name),u])};}
function newMeals(){let make=(id,name,ingredients)=>({id:"starter-"+id,name,servings:4,ingredients:ingredients.map(([name,qty,unit])=>({name,qty:Math.round(qty*1000),unit}))});return {servings:6,recipes:[
make("eggrice","Eggs & rice",[["Eggs",4,"pcs"],["Rice",0.3,"kg"],["Cooking oil",20,"mL"],["Salt",1,"tsp"]]),
make("oats","Banana oatmeal",[["Oats",0.2,"kg"],["Bananas",4,"pcs"],["Milk",0.5,"L"]]),
make("adobo","Chicken adobo & rice",[["Chicken",0.8,"kg"],["Rice",0.3,"kg"],["Soy sauce",80,"mL"],["Vinegar",80,"mL"],["Garlic",6,"pcs"],["Bay leaves",2,"pcs"],["Pepper",1,"tsp"],["Cooking oil",20,"mL"]]),
make("tinola","Chicken tinola & rice",[["Chicken",0.8,"kg"],["Rice",0.3,"kg"],["Sayote",2,"pcs"],["Ginger",0.05,"kg"],["Onion",1,"pcs"],["Garlic",4,"pcs"],["Malunggay",1,"pack"],["Fish sauce",30,"mL"],["Cooking oil",20,"mL"]]),
make("giniling","Pork giniling & rice",[["Ground pork",0.5,"kg"],["Rice",0.3,"kg"],["Potatoes",0.4,"kg"],["Carrots",0.2,"kg"],["Onion",1,"pcs"],["Garlic",4,"pcs"],["Tomato sauce",0.2,"L"],["Cooking oil",20,"mL"],["Salt",1,"tsp"]]),
make("monggo","Ginisang monggo & rice",[["Mung beans",0.25,"kg"],["Rice",0.3,"kg"],["Tomatoes",2,"pcs"],["Onion",1,"pcs"],["Garlic",4,"pcs"],["Malunggay",1,"pack"],["Fish sauce",30,"mL"],["Cooking oil",20,"mL"]]),
make("tuna","Tuna omelet & rice",[["Canned tuna",2,"pcs"],["Eggs",4,"pcs"],["Rice",0.3,"kg"],["Onion",1,"pcs"],["Cooking oil",20,"mL"],["Salt",1,"tsp"]]),
make("sinigang","Pork sinigang & rice",[["Pork",0.6,"kg"],["Rice",0.3,"kg"],["Tomatoes",2,"pcs"],["Onion",1,"pcs"],["Radish",0.2,"kg"],["Kangkong",1,"pack"],["Sinigang mix",1,"pack"],["Fish sauce",30,"mL"]])
],weeks:{}};}
function weekData(s,w){return s.meals.weeks[w]||{slots:{},stock:[]};}
function mealSlot(s,w,k){return weekData(s,w).slots[k]||null;}
function ensureWeek(s,w){return s.meals.weeks[w]||(s.meals.weeks[w]={slots:{},stock:[]});}
function snapshotRecipe(r,servings){return {recipeId:r.id,name:r.name,baseServings:r.servings,servings,ingredients:r.ingredients.map(i=>({...i}))};}
function fillStarterWeek(s,w){const choices=[["oats","adobo","tinola"],["eggrice","monggo","giniling"],["oats","tuna","sinigang"],["eggrice","adobo","monggo"],["oats","tinola","giniling"],["eggrice","sinigang","tuna"],["oats","giniling","adobo"]],p=ensureWeek(s,w);let added=0;for(let d=0;d<7;d++)for(let j=0;j<3;j++){let k=d+"-"+j,r=s.meals.recipes.find(r=>r.id==="starter-"+choices[d][j]);if(r&&!p.slots[k]){p.slots[k]=snapshotRecipe(r,s.meals.servings);added++}}return added;}
function mealNeeds(s,w){let map=new Map(),p=weekData(s,w);for(let m of Object.values(p.slots))for(let i of m.ingredients){let factor=(i.unit==="g"||i.unit==="mL")?1000:1,canonicalI=canonical(i,0),key=canonicalI.key,entry=map.get(key)||{name:canonicalI.name,unit:canonicalI.unit,key,raw:0};entry.raw+=i.qty*m.servings/(m.baseServings*factor);map.set(key,entry);}
let purchased=new Map();for(let t of s.transactions)for(let i of t.items||[])if(i.mealWeek===w){let a=canonical(i);purchased.set(a.key,(purchased.get(a.key)||0)+a.qty);}
let stock=new Map(p.stock.map(i=>{let a=canonical(i);return [a.key,a.qty]}));return [...map.values()].map(r=>{let qty=Math.ceil(r.raw-1e-9),have=stock.get(r.key)||0,bought=purchased.get(r.key)||0;return {name:r.name,unit:r.unit,key:r.key,qty,have,bought,need:Math.max(0,qty-have-bought)};}).sort((a,b)=>a.name.localeCompare(b.name)||a.unit.localeCompare(b.unit));}
function onMealList(s,w,row){return sum(s.grocery.items.filter(i=>(!i.mealWeek||i.mealWeek===w)&&canonical(i,i.planQty).key===row.key).map(i=>canonical(i,i.actual?.qty||i.planQty).qty));}
function syncMeal(s,w){let rows=mealNeeds(s,w),keys=new Set(rows.map(r=>r.key)),g=s.grocery.items,added=0,updated=0,removed=0;
s.grocery.items=g=g.filter(i=>{let remove=i.mealWeek===w&&i.mealGenerated===true&&!i.actual&&!keys.has(canonical(i,i.planQty).key);if(remove)removed++;return !remove;});
for(let r of rows){let candidates=g.filter(i=>(!i.mealWeek||i.mealWeek===w)&&canonical(i,i.planQty).key===r.key),generated=candidates.filter(i=>i.mealWeek===w&&i.mealGenerated&&!i.actual),manual=candidates.filter(i=>!generated.includes(i)),covered=sum(manual.map(i=>canonical(i,i.actual?.qty||i.planQty).qty));for(let i of manual)if(!i.mealWeek)i.mealWeek=w;let deficit=Math.max(0,r.need-covered),existing=generated[0];if(generated.length>1){let drop=new Set(generated.slice(1).map(i=>i.id));s.grocery.items=g=g.filter(i=>!drop.has(i.id));removed+=drop.size;}
if(deficit===0){if(existing){s.grocery.items=g=g.filter(i=>i.id!==existing.id);removed++}continue}
if(existing){if(existing.planQty!==deficit){existing.planQty=deficit;updated++}}else{let same=manual.find(i=>!i.actual&&i.unit===r.unit);if(same){same.planQty+=deficit;updated++}else{g.push({id:uid(),name:r.name,unit:r.unit,planQty:deficit,planPrice:null,actual:null,mealWeek:w,mealGenerated:true});added++}}}
return {added,updated,removed};}
function validate(s){
assert(s&&s.version===VERSION&&s.grocery&&Array.isArray(s.grocery.items)&&Array.isArray(s.transactions)&&Array.isArray(s.pots)&&Array.isArray(s.lastPlan)&&s.monthlyLimits&&typeof s.monthlyLimits==="object"&&!Array.isArray(s.monthlyLimits));
// Additive migration: retain the same key and every v1 record.
if(s.meals===undefined)s.meals=newMeals();
assert(s.meals&&Number.isInteger(s.meals.servings)&&s.meals.servings>=1&&s.meals.servings<=30&&Array.isArray(s.meals.recipes)&&s.meals.recipes.length<=500&&s.meals.weeks&&typeof s.meals.weeks==="object"&&!Array.isArray(s.meals.weeks));
if(s.appearance===undefined)s.appearance={theme:"sage",textSize:"normal",mode:"light"};
assert(s.appearance&&["sage","rose","ocean","amber","lavender","slate"].includes(s.appearance.theme)&&["light","dark","system"].includes(s.appearance.mode)&&["normal","large"].includes(s.appearance.textSize));
if(s.cash===undefined)s.cash={opening:0,moves:[]};if(s.bills===undefined)s.bills=[];
assert(s.cash&&isMoney(s.cash.opening)&&Array.isArray(s.cash.moves)&&Array.isArray(s.bills));
assert((s.grocery.budget===null||isMoney(s.grocery.budget))&&isText(s.grocery.store));
let ids=new Set();let checkId=x=>{assert(isText(x,100)&&x.length&&!ids.has(x),"Duplicate or invalid record ID.");ids.add(x);};
let plan=i=>{assert(i&&isText(i.name,120)&&i.name.trim()&&isText(i.unit,30)&&isQty(i.planQty)&&(i.planPrice===null||isMoney(i.planPrice)));lineTotal(i.planQty,i.planPrice);};
let servings=n=>Number.isInteger(n)&&n>=1&&n<=30;
let ingr=i=>assert(i&&isText(i.name,120)&&i.name.trim()&&MEAL_UNITS.includes(i.unit)&&isQty(i.qty));
let mealList=a=>{assert(Array.isArray(a)&&a.length>0&&a.length<=60);for(let i of a)ingr(i);};
for(let r of s.meals.recipes){checkId(r.id);assert(isText(r.name,120)&&r.name.trim()&&servings(r.servings));mealList(r.ingredients);}
for(let [w,p] of Object.entries(s.meals.weeks)){assert(isDate(w)&&weekStart(w)===w&&p&&p.slots&&typeof p.slots==="object"&&!Array.isArray(p.slots)&&Array.isArray(p.stock)&&p.stock.length<=500);for(let [k,m] of Object.entries(p.slots)){assert(/^[0-6]-[0-2]$/.test(k)&&m&&isText(m.recipeId,100)&&isText(m.name,120)&&m.name.trim()&&servings(m.baseServings)&&servings(m.servings));mealList(m.ingredients);}let stockKeys=new Set();for(let i of p.stock){ingr(i);let k=canonical(i).key;assert(!stockKeys.has(k));stockKeys.add(k);}}
for(let i of s.grocery.items){plan(i);checkId(i.id);assert(i.mealWeek===undefined||(isDate(i.mealWeek)&&weekStart(i.mealWeek)===i.mealWeek));assert(i.mealGenerated===undefined||typeof i.mealGenerated==="boolean");assert(i.actual===null||(i.actual&&isQty(i.actual.qty)&&isMoney(i.actual.price)));if(i.actual)lineTotal(i.actual.qty,i.actual.price);}
for(let i of s.lastPlan)plan(i);
for(let b of s.bills){checkId(b.id);assert(isText(b.name,120)&&b.name.trim()&&isText(b.category,80)&&isMoney(b.amount)&&b.amount>0&&Number.isInteger(b.day)&&b.day>=1&&b.day<=31&&isMonth(b.start)&&(b.end===null||(isMonth(b.end)&&b.end>=b.start)));}
for(let m of s.cash.moves){checkId(m.id);assert(["in","out"].includes(m.kind)&&isMoney(m.amount)&&m.amount>0&&isDate(m.date)&&isText(m.note,250));}
let paid=new Set();
for(let t of s.transactions){checkId(t.id);assert(t.cash===undefined||typeof t.cash==="boolean");if(t.billId!==undefined||t.billMonth!==undefined){let b=s.bills.find(b=>b.id===t.billId);let k=t.billId+"|"+t.billMonth;assert(b&&isMonth(t.billMonth)&&t.billMonth>=b.start&&t.kind==="expense"&&!t.items&&!paid.has(k));paid.add(k);}assert(["income","expense"].includes(t.kind)&&isDate(t.date)&&isText(t.name,120)&&t.name.trim()&&isText(t.category,80)&&isMoney(t.amount));if(t.items!==undefined){assert(t.kind==="expense"&&t.category==="Groceries"&&Array.isArray(t.items)&&t.items.length>0);for(let i of t.items)assert(isText(i.name,120)&&isText(i.unit,30)&&isQty(i.qty)&&isMoney(i.price)&&(i.mealWeek===undefined||(isDate(i.mealWeek)&&weekStart(i.mealWeek)===i.mealWeek)));assert(sum(t.items.map(i=>lineTotal(i.qty,i.price)))===t.amount);}}
for(let p of s.pots){checkId(p.id);assert(isText(p.name,120)&&p.name.trim()&&isMoney(p.opening)&&(p.target===null||isMoney(p.target))&&Array.isArray(p.moves));for(let m of p.moves){checkId(m.id);assert(["deposit","withdraw"].includes(m.kind)&&isMoney(m.amount)&&m.amount>0&&isDate(m.date)&&isText(m.note,250));}assert(potBalance(p)>=0);}
for(let [m,n] of Object.entries(s.monthlyLimits))assert(isMonth(m)&&isMoney(n));
return s;}
function csvCell(value){let s=String(value??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(s){let rows=[["Date","Type","Category / Savings pot","Description","Amount PHP","Cash on hand","Bill month"]];for(let t of s.transactions)rows.push([t.date,t.kind,t.category,t.name,decimal(t.amount),t.cash?"Yes":"",t.billMonth||""]);for(let m of s.cash.moves)rows.push([m.date,"cash "+m.kind,"Cash on hand",m.note,decimal(m.amount),"Yes",""]);for(let p of s.pots){for(let m of p.moves)rows.push([m.date,"savings "+m.kind,p.name,m.note,decimal(m.amount),"",""]);}return rows.map(r=>r.map(csvCell).join(",")).join("\r\n");}
return {VERSION,KEY,date,month,uid,newState,amt,qty,lineTotal,money,decimal,qtyText,groceryTotals,potBalance,monthly,checkout,move,cashBalance,billDue,billRows,billTotals,payBill,MEAL_UNITS,SLOTS,shiftDay,weekStart,canonical,weekData,mealSlot,ensureWeek,snapshotRecipe,fillStarterWeek,mealNeeds,onMealList,syncMeal,validate,csv};
});
