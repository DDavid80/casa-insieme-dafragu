import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distributeCents, redistributeAfter } from '../lib/goal-math.mjs';
test('centesimi redistribuiti senza perdita',()=>assert.deepEqual(distributeCents(10000,3),[3334,3333,3333]));
test('modifica di una quota ricalcola soltanto le successive',()=>{
 let x=[{date:'2026-12-10',cents:8950},{date:'2027-01-10',cents:8950}];
 assert.deepEqual(redistributeAfter(x,0,10000,17900,0).map(x=>x.cents),[10000,7900]);
 assert.deepEqual(x.map(x=>x.cents),[8950,8950]);
});
test('rispetta ordine delle date e quanto già versato',()=>{
 let x=[{date:'2027-03-10',cents:1000},{date:'2027-01-10',cents:1000},{date:'2027-02-10',cents:1000}];
 assert.deepEqual(redistributeAfter(x,2,2000,10000,3000).map(x=>x.cents),[4000,1000,2000]);
});
test('se la quota supera il residuo non produce quote negative',()=>{
 let x=[{date:'2027-01-10',cents:200},{date:'2027-02-10',cents:200}];
 assert.deepEqual(redistributeAfter(x,0,500,400,0).map(x=>x.cents),[500,0]);
});

test('la ridistribuzione preserva le quote già spuntate e non le conta due volte',()=>{
 const entries=[{date:'2027-01-10',cents:1000,settled:true},{date:'2027-02-10',cents:1000},{date:'2027-03-10',cents:1000},{date:'2027-04-10',cents:1000,settled:true}];
 const updated=redistributeAfter(entries,1,1500,5000,2000);
 assert.deepEqual(updated.map(x=>x.cents),[1000,1500,1500,1000]);
 assert.equal(updated[0].settled,true);assert.equal(updated[3].settled,true);
});
