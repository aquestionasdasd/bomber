import * as T from './public/vendor/three.module.js';
import {drawMatch} from './public/stage-visibility.js';
import {batchAvatar} from './public/rig-batches.js';
import {createSectorView,behind,sector,stageKey} from './public/visibility-grid.js';
import assert from 'node:assert/strict';
const parent=new T.Group();
for(let i=0;i<3;i++){
 const g=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({color:i+1}));
 g.position.x=i;parent.add(g);
}
const batches=batchAvatar(T,parent);
assert.equal(batches.length,1);
const {proxy,items}=batches[0];
const raw=new ArrayBuffer(4);
const data={batches:1,ranges:[[0,[0,3]],[0,[3,36]]],hidden:{[sector(0,0,0)]:[0]}};
const mesh=new T.Mesh(new T.BoxGeometry()),g=mesh.geometry;
assert.equal(createSectorView(T,[mesh],raw,data),undefined);
data.key=stageKey(raw);
const view=createSectorView(T,[mesh],raw,data);
const map={world:{userData:{},sectorView:view,visible:true},renderWalls:[{}],renderHidden:[]};
const actor={group:parent,visual:{drawBatches:batches}};
const pass=render=>drawMatch({render},{},{position:new T.Vector3()},map,[actor]);
let checked=false;
assert.throws(()=>pass(()=>{
 assert.ok(proxy.visible&&!items.some(m=>m.visible));
 assert.equal(mesh.geometry.drawRange.count,33);
 assert.deepEqual([...mesh.geometry.index.array.slice(0,33)],[...g.index.array.slice(3)]);
 checked=true;throw Error('render aborted');
}),/render aborted/);
assert.ok(checked&&items.every(m=>m.visible)&&!proxy.visible);
assert.equal(mesh.geometry,g);
items[0].material.emissiveIntensity=2;
pass(()=>assert.ok(!proxy.visible&&items[0].visible));
items[0].material.emissiveIntensity=1;
const bytes=view.stats.indexBytes;
data.hidden[sector(8,0,0)]=[0];
view.begin({x:8,y:0,z:0},[]);
let released=false;
mesh.geometry.addEventListener('dispose',()=>{released=true;});
view.end();
assert.equal(view.stats.indexBytes,bytes);
g.dispose();assert.ok(released);
items[0].position.y=2;
pass(()=>assert.ok(!proxy.visible&&items[0].visible));
assert.ok(behind([0,0,0,1,1,1],[3,0,0,4,1,1],[0,2,-1,2,-1,2]));
assert.ok(!behind([0,0,0,1,1,1],[3,0,0,4,1,1],[0,2,-1,.99,-1,2]));
console.log('PASS conservative sector, stale bake, rigid groups, moving parts, draw failure and ray geometry restoration');

// A draw group hides its individual members temporarily. Only destruction
// should expose an actor standing directly behind one of those members.
const target=new T.Mesh(),enemy=new T.Group();
enemy.position.z=15;
const cover={target,minX:-4,maxX:4,minZ:5,maxZ:6,base:-1,height:4};
const arena={renderWalls:[cover],renderHidden:[],world:{visible:true,userData:{},sectorView:{
 begin(_,hidden){if(target.visible){target.visible=false;hidden.push(target);}},end(){}
}}};
for(const intact of [true,false,true]){
 target.visible=intact;
 drawMatch({render(){
  assert.equal(target.visible,false);
  assert.equal(enemy.visible,!intact);
 }},{},{position:new T.Vector3(0,1.65,0)},arena,[{group:enemy,alive:true}]);
 assert.equal(target.visible,intact);
 assert.equal(enemy.visible,true);
}
console.log('PASS grouped cover occludes until destruction and after restoration');
