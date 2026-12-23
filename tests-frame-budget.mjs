import assert from 'node:assert/strict';
import {watchQueue,createMapLayer} from './public/frame-budget.js';
import {createResolutionBudget} from './public/graphics.js';

assert.equal(watchQueue({}),null);
function integrated(dt,polls){
 const scales=[],budget=createResolutionBudget(s=>scales.push(s));
 let time=0,poll=0,live=0;
 const q=watchQueue({TIMEOUT_EXPIRED:1,
  fenceSync(){poll=0;live++;assert.equal(live,1);return {};},
  clientWaitSync(_,flags,wait){assert.equal(flags,0);assert.equal(wait,0);return ++poll<polls?1:0;},
  deleteSync(){live--;}
 },()=>time);
 budget.resize(1920,1080,1);
 const tick=ms=>{time+=ms;budget.sample(ms/1000,q.delayed());q.submitted();};
 for(let i=0;i<150;i++)tick(dt);
 const first=scales.slice();
 polls=3;
 for(let i=0;i<900;i++)tick(7);
 q.reset();assert.equal(live,0);assert.equal(q.delayed(),false);
 return {first,scales};
}
for(const test of [integrated(7,5),integrated(30,1)]){
 assert.deepEqual(test.first,[1,.88]);assert.equal(test.scales.at(-1),1);
}
assert.deepEqual(integrated(7,3).scales,[1]);
assert.deepEqual(integrated(4,5).scales,[1]);
assert.deepEqual(integrated(16.7,2).scales,[1]);
const fn=createMapLayer(),map={rebuilt:true,collision:{revision:0},world:{userData:{}}};
globalThis.document={createElement:()=>({getContext:()=>({})})};
let painted=0;
const draw=(n,key='a')=>fn(map,key,100,100,n,{drawImage(){}},()=>painted++);
for(let i=0;i<20;i++)draw(i%2+1);
assert.equal(painted,2);
map.collision.revision++;draw(1);draw(2);draw(2,'b');draw(2,'b');
map.world.userData.bomberCollapsed=true;draw(2,'b');
assert.equal(painted,6);
console.log('PASS non-waiting GPU fence, resolution recovery and map layer invalidation');
