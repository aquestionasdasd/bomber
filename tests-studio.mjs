import * as T from './public/vendor/three.module.js';
import {createMap,normalizeMapId} from './public/map.js';
import {graphics} from './public/graphics.js';
import tables from './public/studio/atlases.js';
import assert from 'node:assert/strict';
const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
assert.equal(T.REVISION,'187');
assert.equal(normalizeMapId('fake-v2'),'hashimoto');
const mode=process.argv.includes('--bench');
const make=(id,fast)=>{
 graphics.atlases=fast?tables:null;
 return createMap(T,new T.Scene(),id);
};
function compare(id){
 const map=make(id,true),study=map.lightingStudy;
 assert.ok(study.fast&&study.compatible,id+' must match the offline bake');
 const ref=make(id,false).lightingStudy;
 assert.equal(study.hash,ref.hash);
 assert.equal(study.charts,ref.charts);
 for(const [i,g]of study.groups.entries()){
   if(!g.data)continue;
   const a=g.mesh.geometry.attributes.uv1,b=ref.groups[i].mesh.geometry.attributes.uv1;
   assert.equal(a.count,b.count);
   for(let j=0;j<a.count;j++){
     const err=Math.max(Math.abs(a.getX(j)-b.getX(j)),Math.abs(a.getY(j)-b.getY(j)));
     assert.ok(err*study.size<.032,'Lightmap UV error exceeds 1/32 pixel');
   }
 }
}
function verify(id){
 const original=make(id,true),v=id+'-v2';
 const map=make(v,true),extras=map.colliders.filter(c=>c.studio);
 assert.equal(map.variantId,v);
 assert.equal(normalizeMapId(v),v);
 assert.equal(normalizeMapId(id),id);
 assert.equal(map.colliders.length,original.colliders.length+extras.length);
 assert.ok(extras.length>=4);
 const focus=[...map.sites.flatMap(s=>s.plantPositions.map(p=>({...p,y:p.y??s.y}))),...map.teamSpawns.attack,...map.teamSpawns.defend,...map.landmarks,...(map.gates||[]).flatMap(g=>[g.entry,g.exit])];
 const meshes=[];
 map.world.updateMatrixWorld(true);
 map.world.traverse(o=>{if(o.userData.studio)meshes.push(o);});
 assert.ok(meshes.length>0);
 let shots=0;
 for(const c of extras){
   assert.ok(map.mapShapes.some(s=>s.polygon===c.polygon));
   for(const p of focus){
     if((p.y||0)+1.7>c.base&&c.height>(p.y||0)+.1)
       assert.ok(!map.collision.overlaps(c,p.x,p.z,.44),id+' blocks '+JSON.stringify(p));
   }
   const x=(c.minX+c.maxX)/2,z=(c.minZ+c.maxZ)/2,y=(c.base+c.height)/2;
   assert.ok(!map.collision.rayClear(c.minX-.2,y,z,c.maxX+.2,y,z));
   assert.ok(!map.collision.rayClear(x,y,c.minZ-.2,x,y,c.maxZ+.2));
   // Sample convex hull edges at body height, including the shoulders of
   // rounded cabinets. A collider cannot occlude an invisible slit.
   for(const [i,a] of c.polygon.entries()){
     const b=c.polygon[(i+1)%c.polygon.length],p=new T.Vector3((a[0]+b[0])/2,y,(a[1]+b[1])/2);
     const dir=new T.Vector3(b[1]-a[1],0,a[0]-b[0]).normalize();
     const ray=new T.Raycaster(p.clone().addScaledVector(dir,.13),dir.negate(),0,.23);
     const hit=ray.intersectObjects(meshes,false);
     assert.ok(hit.some(h=>Math.abs(h.distance-.13)<.006),id+' '+c.id+' edge '+i);
     shots++;
   }
 }
 console.log(id,extras.length,'covers,',focus.length,'destinations,',shots,'edge checks');
}
if(!mode){
 for(const id of ['trc','womb','trc-v2','womb-v2'])compare(id);
 for(const id of ['womb','trc','hashimoto','hirakata'])verify(id);
}else{
 for(const id of ['trc-v2','womb-v2']){
   const rows=[[],[]];
   for(let i=0;i<8;i++)for(const flag of [i%2,1-i%2]){
     global.gc?.();
     const t=performance.now();
     const m=make(id,flag);
     if(i>0)rows[flag].push(performance.now()-t);
     assert.equal(m.lightingStudy.fast,!!flag);
   }
   console.log(id,'full build / precomputed atlas, median ms',rows.map(r=>r.sort((a,b)=>a-b)[3].toFixed(1)));
 }
}
