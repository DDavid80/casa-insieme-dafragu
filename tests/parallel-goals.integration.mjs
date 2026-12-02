import {createRequire} from 'node:module';globalThis.require=createRequire(import.meta.url);
import assert from 'node:assert/strict';
globalThis.window={fetch:globalThis.fetch,location:{origin:'https://test.invalid'}};globalThis.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
const e=await import('../.parallel-test-build/engine.mjs');
await e.loadDatabase({settings:[{id:1,title:'Casa',commonAccounts:JSON.stringify(['N26','BPER'])}]});
async function call(path,method,p){const r=await e.routes[path][method](new Request('https://test.invalid'+path,{method,headers:{'Content-Type':'application/json'},...(p?{body:JSON.stringify(p)}:{})}));const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;}
let g=await call('/api/planning','POST',{action:'goal',name:'Test',target:179,goalMode:'shared'});assert.equal(g.item.target,179);let ps=await call('/api/goal-plans','GET');assert.equal(ps.plans.length,1);let config=ps.plans[0].entries;assert.equal(config.mode,'shared');config.plans.Davide={source:'Davide',destination:'N26',entries:[{date:'2026-12-10',cents:10000,settled:true},{date:'2027-01-10',cents:7900}]};
let saved=await call('/api/goal-plans','PUT',{goalId:g.item.id,configuration:config,updatedAt:ps.plans[0].updatedAt});assert.equal(saved.plan.entries.plans.Davide.entries[0].settled,true);
let item=await call('/api/planning','POST',{action:'contribution-with-movement',goalId:g.item.id,source:'Davide',destination:'N26',date:'2026-12-10',amount:100});let state=await e.exportDatabase();assert.equal(item.item.amount,100);assert.equal(state.movements.length,1);assert.equal(state.commonAccountTransactions.length,1);assert.equal(state.commonAccountTransactions[0].sourceMovementId,state.movements[0].id);assert.equal(state.goalPlans[0].goalId,g.item.id);assert.equal(state.goalContributions[0].sourceMovementId,state.movements[0].id);
console.log('OK: creazione, due piani, salvataggio, spunta e registrazione su archivio temporaneo');
