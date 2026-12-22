import {occlusionWalls,hiddenByWall,drawMatch} from './public/stage-visibility.js';
import {accelerateStage} from './public/stage-raycast.js';
import assert from 'node:assert/strict';
import * as T from './public/vendor/three.module.js';
import {createMap} from './public/map.js';
import {graphics} from './public/graphics.js';
import tables from './public/studio/atlases.js';
const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
graphics.atlases=tables;
for(const id of ['womb-v2','trc-v2','hirakata-v2','hashimoto-v2']){
 const map=createMap(T,new T.Scene(),id);
 map.world.updateMatrixWorld(true);
 const walls=occlusionWalls(map);
 if(walls.length){
   const points=[...map.landmarks,...map.teamSpawns.attack,...map.teamSpawns.defend];
   let culled=0;
   for(const a of points)for(const b of points){
     const eye={x:a.x,y:(a.y||0)+1.6,z:a.z},p={x:b.x,y:b.y||0,z:b.z};
     if(!hiddenByWall(walls,eye,p))continue;
     culled++;
     for(const x of [-.8,0,.8])for(const z of [-.8,.8])for(const y of [.05,1.1,2.1])
       assert.equal(map.collision.rayClear(eye.x,eye.y,eye.z,p.x+x,p.y+y,p.z+z),false,'Visible target rejected');
     if(culled===1){
       map.renderWalls=walls;map.renderHidden=[];
       const actor={alive:true,group:{visible:true,position:p}};
       const renderer={render(){assert.equal(actor.group.visible,false);throw Error('test failure');}};
       assert.throws(()=>drawMatch(renderer,null,{position:eye},map,[actor]),/test failure/);
       assert.equal(actor.group.visible,true,'Models must be restored before the next camera');
     }
   }
   assert.ok(culled>0);
 }
 const rays=[];
 for(const p of [...map.landmarks,...map.teamSpawns.attack,...map.teamSpawns.defend]){
   for(let i=0;i<12;i++){
     const a=i*2.4;
     rays.push(new T.Raycaster(new T.Vector3(p.x,(p.y||0)+1.6,p.z),new T.Vector3(Math.sin(a),.22*Math.cos(a*3),Math.cos(a)).normalize(),0,i%3?120:14));
   }
 }
 function measure(){
   const t=performance.now(),rows=rays.map(ray=>ray.intersectObject(map.world,true));
   return {rows,ms:performance.now()-t};
 }
 measure();
 const slow=measure(),t=performance.now(),count=accelerateStage(T,map.world),cost=performance.now()-t;
 const fast=measure();
 assert.ok(count>0);
 const key=hit=>[hit.object.uuid,hit.faceIndex,hit.distance.toFixed(6),hit.uv?.x,hit.uv?.y].join('/');
 slow.rows.forEach((row,i)=>assert.deepEqual(fast.rows[i].map(key).sort(),row.map(key).sort(),id+' ray '+i));
 console.log(id,count,'meshes,',rays.length,'rays, index build / original / accelerated ms',...[cost,slow.ms,fast.ms].map(v=>v.toFixed(1)));
}
