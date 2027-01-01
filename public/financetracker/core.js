(function (root, factory) {
  const api=factory(); if(typeof module==="object"&&module.exports) module.exports=api; else root.Mahal=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const VERSION=1, KEY="mahal.finance.v1";
const LIMIT=999999999999; // cents, bounded for reliable arithmetic
const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
const month=()=>date().slice(0,7);
const uid=()=>globalThis.crypto?.randomUUID?.()||`m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const newState=()=>({version:VERSION,grocery:{budget:null,store:"",items:[]},transactions:[],pots:[],monthlyLimits:{},lastPlan:[]});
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
function checkout(state,{store,when,id=uid()}){let items=state.grocery.items.filter(i=>i.actual!==null);if(!items.length)throw Error("Price at least one item first.");let cents=sum(items.map(i=>lineTotal(i.actual.qty,i.actual.price)));let tx={id,kind:"expense",date:when,name:store||"Grocery trip",category:"Groceries",amount:cents,items:items.map(i=>({name:i.name,unit:i.unit,qty:i.actual.qty,price:i.actual.price}))};state.lastPlan=items.map(i=>({name:i.name,unit:i.unit,planQty:i.actual.qty,planPrice:i.actual.price}));state.transactions.push(tx);state.grocery.items=state.grocery.items.filter(i=>i.actual===null);return tx;}
function move(p,kind,amount,date,note="",id=uid()){if(kind!=="deposit"&&kind!=="withdraw")throw Error("Invalid transfer type.");if(!Number.isSafeInteger(amount)||amount<=0||amount>LIMIT)throw Error("Invalid transfer amount.");if(kind==="withdraw"&&amount>potBalance(p))throw Error("Not enough tracked savings for that withdrawal.");p.moves.push({id,kind,amount,date,note});}
const isMoney=v=>Number.isSafeInteger(v)&&v>=0&&v<=LIMIT;
const isQty=v=>Number.isSafeInteger(v)&&v>0&&v<=100000000;
const isText=(v,max=250)=>typeof v==="string"&&v.length<=max;
const isDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const isMonth=v=>typeof v==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
function assert(cond,msg="Invalid backup file."){if(!cond)throw Error(msg);}
function validate(s){
assert(s&&s.version===VERSION&&s.grocery&&Array.isArray(s.grocery.items)&&Array.isArray(s.transactions)&&Array.isArray(s.pots)&&Array.isArray(s.lastPlan)&&s.monthlyLimits&&typeof s.monthlyLimits==="object"&&!Array.isArray(s.monthlyLimits));
assert((s.grocery.budget===null||isMoney(s.grocery.budget))&&isText(s.grocery.store));
let ids=new Set();let checkId=x=>{assert(isText(x,100)&&x.length&&!ids.has(x),"Duplicate or invalid record ID.");ids.add(x);};
let plan=i=>{assert(i&&isText(i.name,120)&&i.name.trim()&&isText(i.unit,30)&&isQty(i.planQty)&&(i.planPrice===null||isMoney(i.planPrice)));lineTotal(i.planQty,i.planPrice);};
for(let i of s.grocery.items){plan(i);checkId(i.id);assert(i.actual===null||(i.actual&&isQty(i.actual.qty)&&isMoney(i.actual.price)));if(i.actual)lineTotal(i.actual.qty,i.actual.price);}
for(let i of s.lastPlan)plan(i);
for(let t of s.transactions){checkId(t.id);assert(["income","expense"].includes(t.kind)&&isDate(t.date)&&isText(t.name,120)&&t.name.trim()&&isText(t.category,80)&&isMoney(t.amount));if(t.items!==undefined){assert(t.kind==="expense"&&t.category==="Groceries"&&Array.isArray(t.items)&&t.items.length>0);for(let i of t.items)assert(isText(i.name,120)&&isText(i.unit,30)&&isQty(i.qty)&&isMoney(i.price));assert(sum(t.items.map(i=>lineTotal(i.qty,i.price)))===t.amount);}}
for(let p of s.pots){checkId(p.id);assert(isText(p.name,120)&&p.name.trim()&&isMoney(p.opening)&&(p.target===null||isMoney(p.target))&&Array.isArray(p.moves));for(let m of p.moves){checkId(m.id);assert(["deposit","withdraw"].includes(m.kind)&&isMoney(m.amount)&&m.amount>0&&isDate(m.date)&&isText(m.note,250));}assert(potBalance(p)>=0);}
for(let [m,n] of Object.entries(s.monthlyLimits))assert(isMonth(m)&&isMoney(n));
return s;}
function csvCell(value){let s=String(value??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(s){let rows=[["Date","Type","Category / Savings pot","Description","Amount PHP"]];for(let t of s.transactions)rows.push([t.date,t.kind,t.category,t.name,decimal(t.amount)]);for(let p of s.pots){for(let m of p.moves)rows.push([m.date,"savings "+m.kind,p.name,m.note,decimal(m.amount)]);}return rows.map(r=>r.map(csvCell).join(",")).join("\r\n");}
return {VERSION,KEY,date,month,uid,newState,amt,qty,lineTotal,money,decimal,qtyText,groceryTotals,potBalance,monthly,checkout,move,validate,csv};
});
