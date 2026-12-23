import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {makePlanner} from '../public/route-planner.js';
import {createCollisionIndex} from '../public/collision.js';
import {gzipSync,gunzipSync} from 'node:zlib';
import {writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from '../public/vendor/three.module.js';
import {createRebuilt} from '../public/architecture.js';
import {createTrcNavigation} from '../public/trc-navigation.js';
import {planKey,decodeRoutes} from '../public/route-data.js';

// Only the label textures of the cosmetic buses need a canvas in Node.
const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};

for(const id of ['womb','trc','hashimoto','hirakata']){
 const plan=(await import('../public/architecture/'+id+'.js')).default;
 const m=createRebuilt(T,new T.Scene(),id);
 const opts={ladders:m.ladders,maxNeighbourRise:.72};
 let graph;
 const nav=createTrcNavigation(m,{...opts,capture:g=>graph=g});
 const lanes=m.lanes.map(l=>l.points[Math.floor(l.points.length/2)]);
 const starts=[...m.teamSpawns.attack,...m.teamSpawns.defend,...lanes,m.spawn];
 const goals=[...m.sites,...m.sites.flatMap(s=>s.plantPositions),...lanes,m.spawn];
 const paths=new Map();
 for(const a of starts)for(const b of goals)for(const gate of m.gates?[0,1]:[0]){
  const key=[a.x,a.z,a.y,b.x,b.z,b.y,gate].join(',');
  paths.set(key,nav.path(a.x,a.z,b.x,b.z,a.y,b.y,!!gate));
 }
 const data={key:planKey(plan),...graph,grid:m.collision.exportGrid(),openings:[...paths]};
 const path=new URL('../public/architecture/'+id+'.routes.bin',import.meta.url);
 const raw=JSON.stringify(data);
 if(process.argv.includes('--check'))assert.equal(gunzipSync(readFileSync(path)).toString()===raw,true,id+' stale graph');
 else writeFileSync(path,gzipSync(raw,{level:9}));
 const bake=decodeRoutes(JSON.parse(raw),plan);
 assert.throws(()=>decodeRoutes({...bake,key:'stale'},plan));
 assert.throws(()=>decodeRoutes({...bake,dest:[]},plan));
 const index=createCollisionIndex(m.colliders,5,bake.grid);
 assert.deepEqual(index.exportGrid(),m.collision.exportGrid());
 index.invalidate();
 assert.deepEqual(index.exportGrid(),m.collision.exportGrid());
 const baked=createTrcNavigation({...m,routeBake:bake},opts);
 for(const [key,result] of paths){
  const [x,z,y,u,w,v,g]=key.split(',').map(Number);
  assert.deepEqual(baked.path(x,z,u,w,y,v,!!g),result);
 }
 // Exercise the exact module worker and the production structured clone.
 let payload;
 const setup=makePlanner({...m,routeBake:bake},baked,class {
  postMessage(data){payload=data;}
  terminate(){}
 });
 setup.begin({round:1});setup.close();
 const url=new URL('../public/route-worker.js',import.meta.url);
 const worker=new Worker(`
   const {parentPort}=require('node:worker_threads');
   global.self={postMessage:v=>parentPort.postMessage(v)};
   import(${JSON.stringify(url.href)}).then(()=>parentPort.on('message',data=>self.onmessage({data})));
 `,{eval:true});
 let pairs=0;
 try{
 const ask=async data=>{
  const done=once(worker,'message',{signal:AbortSignal.timeout(5000)});
  worker.postMessage(data);
  return (await done)[0];
 };
 assert.equal((await ask(payload)).ready,true);
 for(const a of starts)for(const b of m.landmarks){
  const args=[a.x,a.z,b.x,b.z,a.y,b.y,!!(pairs++%2)];
  const expected=nav.path(...args);
  assert.deepEqual(baked.path(...args),expected);
  assert.deepEqual((await ask({args,token:pairs})).points,expected);
 }
 for(const {from:a,to:b} of [...(m.drops||[]),...(m.gates||[]).map(g=>({from:g.entry,to:g.exit})),
     ...m.ladders.map(l=>({from:{x:l.x,z:l.z,y:0},to:l.exit}))]){
  const args=[a.x,a.z,b.x,b.z,a.y,b.y,true];
  assert.deepEqual((await ask({args,token:0})).points,nav.path(...args));
 }
 if(id==='hirakata'){
  const times=[],main=[];
  for(let i=0;i<5;i++){
   m.collision.invalidate();
   const start=performance.now();
   const roundtrip=ask(payload);main.push(Math.round((performance.now()-start)*100)/100);
   await roundtrip;times.push(Math.round((performance.now()-start)*10)/10);
  }
  console.log('worker reinitialization round trips (ms)',times,'sender',main);
 }
 }finally{await worker.terminate();}
 console.log(id,nav.nodeCount,'nodes',paths.size,'cached routes',pairs,'live routes verified');
}
