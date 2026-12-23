import {activateBatches} from './public/rig-batches.js';
import {drawMatch} from './public/stage-visibility.js';
import * as T from './public/vendor/three.module.js';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {createRebuilt,fetchArchitecture,architectureBatches} from './public/architecture.js';
import {graphics} from './public/graphics.js';
import {sphereDetails,activateDetail} from './public/actor-detail.js';
import {sectorBox,createSectorView} from './public/visibility-grid.js';
const group=new T.Group(),body=new T.Mesh(new T.SphereGeometry(1,24,16)),head=body.clone();
head.userData.head=true;group.add(body,head);
const src=body.geometry,items=sphereDetails(T,group,[]);
assert.equal(items.length,1);
const bot={group,visual:{sphereDetails:items}};
const counts=[];
for(const x of [0,19,17,40,80,10]){
 const restore=[];
 activateDetail(bot,{x,y:1,z:0},restore);
 assert.equal(head.geometry,src);
 const g=body.geometry;
 assert.equal(g.attributes.position,src.attributes.position);
 assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
 counts.push(g.index.count);
 for(const i of restore)i.mesh.geometry=i.levels[0];
}
assert.ok(counts[0]>counts[1]&&counts[1]===counts[2]&&counts[2]>counts[3]&&counts[3]>counts[4]&&counts[5]===counts[0]);
console.log('PASS avatar LOD and hysteresis',counts.map(n=>n/3));
const seen=[],zoomStage={renderWalls:[{}],renderHidden:[],world:{userData:{},visible:true,
 sectorView:{begin(eye,hidden,allow){seen.push(allow);},end(){}}
}};
bot.visual.drawBatches=[];
for(const [fov,zoom,full] of [[76,1,false],[40,1,true],[76,2,true],[76,1,false]]){
 drawMatch({render(){
  assert.equal(body.geometry===src,full);
  assert.equal(head.geometry,src);
 }},{},{fov,zoom,position:{x:80,y:1,z:0}},zoomStage,[bot]);
 assert.equal(body.geometry,src);
}
assert.deepEqual(seen,[true,false,false,true]);

const root=new T.Group(),batches=[];
for(let j=0;j<5;j++){
 const frame=new T.Group();
 frame.matrixAutoUpdate=false;frame.matrix.makeTranslation(j,.5,0);
 const mesh=new T.Mesh(new T.SphereGeometry(1,18,12),new T.MeshStandardMaterial({color:j+1}));
 mesh.scale.set(.12,.23,.1);
 frame.add(mesh);root.add(frame);
}
const details=sphereDetails(T,root,batches),hidden=[],shown=[];
assert.equal(batches.length,1);
activateBatches(batches,hidden,shown);
assert.equal(hidden.length,5);
const proxy=shown[0],matrix=new T.Matrix4();
assert.ok(proxy.isInstancedMesh);
proxy.getMatrixAt(3,matrix);assert.equal(matrix.elements[12],3);
const saved=[];
activateDetail({group:root,visual:{sphereDetails:details}},{x:70,y:0,z:0},saved);
assert.ok(proxy.geometry.index.count<hidden[0].geometry.index.count);
for(const i of saved)i.mesh.geometry=i.levels[0];
for(const m of hidden)m.visible=true;
proxy.visible=false;
root.children[1].visible=false;
activateBatches(batches,[],[]);
assert.equal(proxy.visible,false);
root.children[1].visible=true;
root.children[1].matrix.makeScale(-1,1,1);
activateBatches(batches,[],[]);
assert.equal(proxy.visible,false);
root.children[1].matrix.identity();
root.children[1].children[0].material.emissive.setHex(0x10000);
activateBatches(batches,[],[]);
assert.equal(proxy.visible,false);
console.log('PASS joint instancing, transforms, partial visibility and LOD');
const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
graphics.economy=true;
globalThis.fetch=async url=>new Response(Uint8Array.from(readFileSync(url)));
for(const id of ['womb','trc','hashimoto','hirakata']){
 await fetchArchitecture(id);
 const map=createRebuilt(T,new T.Scene(),id);
 const view=map.world.sectorView;
 assert.ok(view&&map.routeBake);
 const read=suffix=>gunzipSync(readFileSync(new URL('./public/architecture/'+id+suffix,import.meta.url)));
 const raw=Uint8Array.from(read('.bin')).buffer;
 const layout=architectureBatches(new DataView(raw),id);
 const lod=JSON.parse(read('.lod.bin')),pvs=JSON.parse(read('.visibility.bin'));
 assert.equal(lod.key,pvs.key);
 const parts=map.world.children.filter(p=>p.name.startsWith(id+' / architecture '));
 const original=parts.map(p=>p.geometry);
 assert.equal(layout.length,original.length);
 for(const b of layout)for(const p of b.parts){
  const list=lod.parts[p.offset]||[];
  if(b.target)assert.equal(list.length,0);
  for(let i=0;i<list.length;i+=3){
   assert.ok(list[i]>=0&&list[i+1]<=p.len&&list[i+1]>list[i]&&list[i]%3===0&&list[i+1]%3===0);
   assert.ok(lod.zones[list[i+2]]);
  }
 }
 const full=original.reduce((n,g)=>n+g.index.count/3,0);
 const eyes=Object.keys(pvs.hidden).map(k=>{const [x,y,z]=sectorBox(k);return{x:x+.5,y:y+.5,z:z+.5};});
 if(id==='hirakata'){
  // Look outside the bake so all intact bus targets are candidates.
  const off={x:1000,y:0,z:1000},hidden=[];
  view.begin(off,hidden,false);
  const combined=hidden.slice();
  assert.ok(combined.length>0);
  view.end();for(const m of hidden)m.visible=true;
  const victim=combined[0];
  for(const bad of ['visible','matrix','material']){
   const mat=victim.material;
   if(bad==='visible')victim.visible=false;
   if(bad==='matrix')victim.matrix.makeTranslation(1,0,0);
   if(bad==='material')victim.material=mat.clone();
   const gone=[];
   view.begin(off,gone,false);
   assert.ok(!gone.includes(victim)&&gone.length<combined.length);
   assert.equal(victim.geometry,original[parts.indexOf(victim)]);
   view.end();for(const m of gone)m.visible=true;
   victim.visible=true;victim.matrix.identity();victim.material=mat;
  }
 }
 const times=[];
 let maxLod=0;
 function run(eye,allow=true){
  const hidden=[],start=performance.now();
  view.begin(eye,hidden,allow);
  maxLod=Math.max(maxLod,view.stats.lodTriangles);
  if(!allow)assert.equal(view.stats.lodTriangles,0);
  times.push(performance.now()-start);
  const remaining=parts.reduce((n,m)=>n+(m.visible?Math.min(m.geometry.drawRange.count,m.geometry.index.count)/3:0),0);
  assert.equal(remaining+view.stats.lodTriangles+view.stats.hiddenTriangles,full);
  view.end();
  for(const o of hidden)o.visible=true;
  assert.ok(parts.every((p,i)=>p.geometry===original[i]));
 }
 for(const eye of eyes)run(eye);
 const far={x:1000,y:0,z:1000};
 run(far);assert.ok(maxLod>0&&view.stats.lodTriangles>0);
 run(far,false);run(far,true);
 const broken=structuredClone(pvs);
 broken.ranges[0][1][0]+=3;
 assert.equal(createSectorView(T,parts,raw,broken,lod,layout),undefined);
 times.length=0;
 run({x:5.9,y:1.65,z:0});
 const before=view.stats.transitions;
 for(let i=0;i<100;i++){
  run({x:6.1,y:1.65,z:0});
  run({x:6.1,y:2.3,z:0});
  run({x:6.1,y:1.65,z:0});
  run({x:5.9,y:1.65,z:0});
 }
 assert.equal(view.stats.transitions-before,400);
 times.shift();times.sort((a,b)=>a-b);
 console.log(id,eyes.length,'sectors, max LOD',maxLod,'400 transitions CPU p95/max ms',times[Math.floor(times.length*.95)].toFixed(3),times.at(-1).toFixed(3),'index bytes',view.stats.indexBytes);
 const empty=createSectorView(T,parts,raw,pvs,{...lod,parts:{}},layout);
 empty.begin(far,[],true);empty.end();
 assert.throws(()=>assert.ok(empty.stats.lodTriangles>0));
 const plain=createSectorView(T,parts,raw,pvs,{...lod,key:'stale'},layout);
 plain.begin({x:1000,y:0,z:1000},[]);plain.end();
 assert.equal(plain.stats.lodTriangles,0);
}
