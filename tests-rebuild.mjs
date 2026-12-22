import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as T from './public/vendor/three.module.js';
import { createMap,normalizeMapId } from './public/map.js';
import { supplyArchitecture } from './public/architecture.js';
import { aimContext,createResolutionBudget,renderProfile } from './public/graphics.js';
import { createNavigation } from './public/navigation.js';
import { isInsideSite } from './public/site-areas.js';
import { drawMatch,hiddenByWall,occlusionWalls } from './public/stage-visibility.js';
import { createBuildingCollapse } from './public/building-collapse.js';
import { rampHeight } from './public/collision.js';

const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
for(const id of ['womb','trc','hashimoto','hirakata']){
  for(const version of ['','-v2','-v3'])assert.equal(normalizeMapId(id+version),id+version);
  const bytes=gunzipSync(readFileSync(new URL('./public/architecture/'+id+'.bin',import.meta.url)));
  supplyArchitecture(id,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const m=createMap(T,new T.Scene(),id+'-v3');
  assert.equal(m.variantId,id+'-v3');
  const sourceCount=bytes.readUInt32LE(0);
  let sourceIndices=0,sourceVertices=0,offset=4;
  for(let i=0;i<sourceCount;i++){
    const vertices=bytes.readUInt32LE(offset)&0x7fffff,indices=bytes.readUInt32LE(offset+4);
    sourceIndices+=indices;sourceVertices+=vertices;offset+=8+vertices*12+indices*4;
  }
  const parts=m.world.children.filter(o=>o.name.includes(' / architecture '));
  assert.ok(parts.length>0&&parts.length<sourceCount);
  assert.equal(m.stats.renderBatches,parts.length);
  assert.equal(parts.reduce((n,o)=>n+o.geometry.index.count,0),sourceIndices);
  assert.equal(parts.reduce((n,o)=>n+o.geometry.attributes.position.count,0),sourceVertices);
  for(const o of parts){
    assert.ok(Number.isFinite(o.geometry.boundingSphere.radius));
    const index=o.geometry.index;
    assert.equal(index.count%3,0);
    assert.ok(index.array.every(i=>i<o.geometry.attributes.position.count));
  }
  const points=[...m.landmarks,...m.teamSpawns.attack,...m.teamSpawns.defend,...m.sites.flatMap(s=>s.plantPositions)];
  for(const p of points){
    assert.ok(!m.collision.blocked(p.x,p.z,.41,p.y,1.7),id+' obstructed '+p.id);
    assert.ok(m.walkHeights(p.x,p.z).some(y=>Math.abs(y-p.y)<.01),id+' unsupported '+p.id);
  }
  // Fire across the cover at crouching and standing eye heights. Offsets
  // are along the long axis, so the taxi test crosses both cab and bonnet.
  const coverSight=(name,x,z,base,angle,standingClear,offset=0)=>{
    const a=angle*Math.PI/180, c=Math.cos(a),s=Math.sin(a);
    const side=(d,h)=>[x+offset*c-d*s,base+h,z+offset*s+d*c];
    const across=h=>m.collision.rayClear(...side(-3,h),...side(3,h));
    assert.equal(across(1.08),false,name+' leaks low shot');
    assert.equal(across(1.62),standingClear,name+' standing sightline');
  };
  if(id==='womb'){
    coverSight('main speaker',-5.5,-6,4.2,0,false);
    coverSight('dance floor sofa',5.2,-9,4.2,-32,true);
  }else if(id==='trc'){
    coverSight('record booth',-23,-32,0,23,false);
    coverSight('listening desk',-26.36,-22.3,0,0,true);
  }else if(id==='hashimoto'){
    coverSight('taxi cabin',-24,24,0,-12,false);
    coverSight('taxi bonnet',-24,24,0,-12,true,2.95);
  }else if(id==='hirakata'){
    coverSight('deck bookshelf',26,-8,5,90,false);
    coverSight('terrace counter',39,-6,5,0,true);
  }
  // Sample identical occupied positions at standing eye height on both sides.
  const peeks={
    womb:[
      ['wa',[-12,1,4.2],[[-8,-6],[-5,-10],[0,-8],[6,-7],[4,-3],[1,0],[0,2.6,8.4]],[3,4,5]],
      ['wae',[13,-9,4.2],[[8,-13],[3,-12],[0,-8],[4,-6],[9,-3],[-2,-3],[0,2.6,8.4]],[0]],
      ['wb',[-10,-7,12.6],[[-12,-13],[-9,-18],[-4,-16],[1,-13],[5,-17],[-1,-9.65],[6,-10.3]],[1,2]],
      ['wbe',[10,-8.4,12.6],[[8,-17],[3,-19],[-2,-17],[-6,-12],[1,-11],[-1,-9.65],[5,-8]],[1]],
    ],
    trc:[
      ['ta',[-30,-10,0],[[-41,-24,3.6],[-38.3,-28],[-34,-29],[-30,-28],[-27,-33],[-22,-26],[-18,-20]],[3,4,5]],
      ['tb',[31,-7,0],[[19.5,-21],[23,-22],[28,-28],[32,-30],[38,-32],[41,-22],[38.6,-19]],[2,3]],
      ['tas',[-17,-18,0],[[-29,-19.8],[-30,-24],[-34,-28],[-29,-33],[-20,-27],[-39,-20],[-31,-26]],[0,1,5]],
      ['tbs',[13,-21,0],[[21,-16],[29,-20],[30.5,-24],[31,-28],[27,-32],[18,-30],[39,-22]],[0,1,2]],
    ],
    hashimoto:[['east',[34,21,5],[[24,15],[15,15],[26,4],[33,-1],[40,8],[43,-1]],[3]]],
    hirakata:[['west',[-46,17,0],[[-50,0],[-47,-11],[-35,-4],[-29,-4],[-22,0],[-37,0]],[0,1]]]
  };
  for(const [name,view,targets,want] of peeks[id]){
    const eye=([x,z,y=view[2]])=>[x,y+1.62,z];
    for(const [x,z,y=view[2]] of [view,...targets]){
      assert.ok(!m.collision.blocked(x,z,.36,y,1.7),name+' invalid sightline target '+[x,z,y]);
      assert.ok(m.walkHeights(x,z).some(h=>Math.abs(h-y)<.01),name+' unsupported sightline target');
    }
    const visible=targets.flatMap((to,i)=>m.collision.rayClear(...eye(view),...eye(to))?[i]:[]);
    assert.deepEqual(visible,want,name+' first peek');
  }
  if(id==='hashimoto'||id==='hirakata'){
    for(const a of m.teamSpawns.attack)for(const b of m.teamSpawns.defend){
      assert.ok(!m.collision.rayClear(a.x,a.y+1.62,a.z,b.x,b.y+1.62,b.z),id+' exposed spawn');
    }
  }
  if(id==='hirakata'){
    // Check the bus body and its swept corners under the pedestrian bridge.
    for(let tick=0;tick<600;tick++)for(const p of m.traffic.poses(tick/30)){
      const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
      for(let a=-5;a<=5;a++)for(const b of [-.96,0,.96]){
        const x=p.x+a*s+b*c,z=p.z+a*c-b*s;
        assert.ok(!m.collision.blocked(x,z,.34,.02,3.24),'bus obstruction at '+tick);
      }
    }
  }
  const occluders=occlusionWalls(m);
  let hidden=0;
  for(const a of points){
    const eye={x:a.x,y:a.y+1.55,z:a.z};
    for(const b of points){
      if(!hiddenByWall(occluders,eye,b,m.minY))continue;
      hidden++;
      for(const dx of [-.34,.34])for(const dz of [-.34,.34])for(const dy of [.18,1.69]){
        assert.ok(!m.collision.rayClear(eye.x,eye.y,eye.z,b.x+dx,b.y+dy,b.z+dz),id+' occluded a visible actor');
      }
    }
  }
  assert.ok(hidden>0);
  const nav=createNavigation(m);
  if(id==='hirakata'){
    // The opaque high end of the centre stair blocks the opposite spawn.
    const stair=occluders.filter(b=>b.minZ===-21.5&&b.maxZ===b.minZ);
    const eye={x:0,y:1.62,z:65};
    assert.ok(hiddenByWall(stair,eye,{x:0,y:0,z:-53},m.minY));
    assert.ok(!hiddenByWall(stair,eye,{x:5,y:0,z:-53},m.minY));
    assert.ok(!hiddenByWall(stair,eye,{x:0,y:5,z:-53},m.minY));
    const d=m.destruction,groups=d.groups;
    const fixed=[...m.colliders],radar=[...m.mapShapes];
    const impact={x:-7,z:23,yaw:0};
    const through=()=>nav.clearSegment(-7,24,-7,36,0,0);
    const shot=()=>m.collision.rayClear(-7,1.62,24,-7,1.62,36);
    assert.equal(groups.length,41);
    assert.equal(shot(),false);
    assert.equal(through(),false);
    assert.equal(nav.isWalkable(-7,30),false);
    const behindIsland=()=>hiddenByWall(occluders,{x:-7,y:1.62,z:24},{x:-7,y:0,z:36},m.minY);
    assert.ok(behindIsland());
    const [hit]=d.breakAt(impact,impact,1);
    const island=groups[hit];
    assert.equal(d.breakAt(impact,impact,1.1).length,0);
    assert.ok(shot()&&through()&&nav.isWalkable(-7,30));
    assert.equal(nav.path(-7,24,-7,36).length,1);
    assert.ok(!behindIsland());
    assert.deepEqual(groups.filter(g=>!g.nodes[0].visible).map(g=>g.index),[hit]);
    assert.ok(m.walkHeights(-7,30).includes(5),'bridge above island survives');
    const snapshot=d.snapshot();
    assert.equal(snapshot.length,12);
    assert.equal(d.restore('ff'+'00'.repeat(10),2),false);
    assert.equal(d.snapshot(),snapshot);
    d.reset();
    assert.ok(behindIsland()&&!shot()&&!through()&&!nav.isWalkable(-7,30));
    assert.ok(d.restore(snapshot,2)&&shot()&&through());
    assert.ok(!island.nodes[0].visible&&island.nodes[0].userData.busDebrisHidden);
    // Validate every Blender export, including attached trim and lettering.
    for(const g of groups){
      const x=(g.minX+g.maxX)/2,z=(g.minZ+g.maxZ)/2;
      assert.equal(g.nodes.length,1);
      assert.equal(g.shapes.length,1);
      const box=new T.Box3().setFromObject(g.nodes[0]);
      assert.ok(box.min.x<x&&x<box.max.x&&box.min.z<z&&z<box.max.z,g.id+' mesh binding');
      const p={x,z,yaw:0};
      d.breakAt(p,p,3);
      assert.ok(!g.nodes[0].visible&&!m.colliders.includes(g.colliders[0])&&!m.mapShapes.includes(g.shapes[0]));
    }
    assert.equal(m.ramps.length,5);
    assert.equal(m.colliders.length,fixed.length-groups.length);
    d.reset();
    assert.ok(groups.every(g=>g.nodes[0].visible));
    assert.deepEqual(m.colliders,fixed);
    assert.deepEqual(m.mapShapes,radar);
    console.log('PASS',groups.length,'bus targets, ray, shortcut, bridge, reset');
  }
  const range=m.rangeArea.spawn;
  for(const p of m.rangeArea.targets){
    assert.ok(nav.isWalkable(p.x,p.z),id+' practice target '+p.x);
    assert.ok(m.collision.rayClear(range.x,1.5,range.z,p.x,1.5,p.z));
  }
  assert.ok(!m.collision.blocked(range.x,range.z-3.2,.6,0,1.7));
  for(const team of ['attack','defend']){
    const a=m.teamSpawns[team][0];
    for(const p of m.sites){
      for(const spot of p.plantPositions)assert.ok(isInsideSite(p,spot.x,spot.z,{margin:.4}));
      assert.ok(nav.path(a.x,a.z,p.x,p.z,a.y,p.y).length,id+' '+team+' '+p.id);
    }
  }
  // An eye ray at standing height must clear the flight when looking uphill.
  for(const r of m.ramps){
    const end=t=>{
      const x=r.minX+(r.maxX-r.minX)*(r.axis==='x'?t:.5);
      const z=r.minZ+(r.maxZ-r.minZ)*(r.axis==='x'?.5:t);
      return [x,rampHeight(r,x,z)+1.55,z];
    };
    assert.ok(m.collision.rayClear(...end(.015),...end(.985)),id+' '+r.id);
    assert.ok(!m.collision.rayClear(...end(.5),...end(.5).map((v,i)=>i===1?v-2:v)));
  }
  if(m.gates){
    assert.equal(m.gates.length,2);
    for(const g of m.gates)for(const p of [g.entry,g.exit])assert.ok(!m.collision.blocked(p.x,p.z,.4,p.y,1.7));
    assert.equal(m.collision.rayClear(0,14,-7,0,6,-7),false);
    assert.ok(m.collision.rayClear(0,10,1.67,0,6,-7));
  }
  if(m.traversal){
    const t=m.traversal;
    for(const door of t.doors){
      const actor={x:door.x-1,z:door.z,y:0,alive:true};
      const sight=()=>m.collision.rayClear(actor.x,1,actor.z,door.x+1,1,door.z);
      assert.ok(!sight());
      t.interact(actor,t.nearby(actor),0);
      assert.ok(sight());
    }
    t.reset();
    const ladder=m.ladders[0],actor={x:ladder.x,z:ladder.z,y:0,alive:true};
    assert.equal(t.interact(actor,t.nearby(actor),1),'ladder');
    for(let i=0;i<100&&actor.trcLadder;i++)t.climb(actor,1,.05);
    assert.equal(actor.z,ladder.exit.z);
    assert.equal(actor.y,ladder.height);
    assert.ok(!m.collision.blocked(-48,-5,.4,0,1.15));
    assert.ok(m.collision.blocked(-48,-5,.4,0,1.7));
  }
  const collapse=createBuildingCollapse(T,m);
  collapse.start({time:0});
  assert.ok(m.collapseFloor.visible);
  assert.equal(m.colliders.length,0);
  collapse.reset();
  assert.ok(!m.collapseFloor.visible);
  assert.ok(m.colliders.length);
  console.log('PASS',m.variantId,points.length,'spawn, waypoint and plant checks;',m.ramps.length,'stairs');
}
{
  const chrome='Chrome/159.0.0.0 Safari/537.36';
  const profile=(query,ua=chrome)=>renderProfile(ua,new URLSearchParams(query));
  assert.deepEqual(profile(''),{backend:'webgl2',economy:true,lowLatency:true});
  assert.deepEqual(profile('quality=high'),{backend:'auto',economy:false,lowLatency:false});
  assert.equal(profile('renderer=classic').backend,'classic');
  assert.equal(profile('renderer=webgpu').backend,'webgpu');
  assert.equal(profile('lowLatencyCanvas=0').lowLatency,false);
  assert.deepEqual(profile('',chrome+' Edg/159'),{backend:'webgl2',economy:true,lowLatency:false});
  assert.equal(profile('','Android '+chrome).backend,'auto');
  assert.equal(aimContext({getContext:()=>null},false),undefined);
  assert.equal(aimContext({getContext(){throw Error('unsupported');}},false),undefined);
  const attrs=aimContext({getContext:(name,attrs)=>name==='webgl2'&&attrs},false);
  assert.ok(attrs.desynchronized&&!attrs.antialias&&!attrs.preserveDrawingBuffer);
  console.log('PASS desktop rendering profiles');
}
{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),group=new T.Group(),head=new T.Object3D();
  scene.add(camera,group);group.add(head);
  head.position.y=1.6;group.position.z=-20;camera.position.y=1.5;
  const bot={group,alive:true};
  const map={world:scene,rebuilt:true,renderHidden:[],renderWalls:[
    {minX:-4,maxX:4,minZ:-11,maxZ:-10,base:0,height:4}
  ]};
  const renderer={backend:{},render(){
    assert.equal(scene.matrixWorldAutoUpdate,false);
    assert.equal(group.visible,false);
    assert.equal(head.matrixWorld.elements[14],0);
    assert.equal(camera.matrixWorldInverse.elements[13],-1.5);
    throw Error('test interrupted pass');
  }};
  assert.throws(()=>drawMatch(renderer,scene,camera,map,[bot]),/test interrupted pass/);
  assert.ok(scene.matrixWorldAutoUpdate&&group.visible&&!map.renderHidden.length);
  group.position.x=15;
  renderer.render=()=>{
    assert.ok(group.visible);
    assert.deepEqual(head.matrixWorld.elements.slice(12,15),[15,1.6,-20]);
  };
  drawMatch(renderer,scene,camera,map,[bot]);
  assert.ok(scene.matrixWorldAutoUpdate);
  console.log('PASS visible transforms, reveal and interrupted render cleanup');
}
const ratios=[],budget=createResolutionBudget(dpr=>ratios.push(dpr));
budget.resize(3840,2160,2);
const frames=(n,dt)=>{for(let i=0;i<n;i++)budget.sample(dt);};
frames(150,.016);
budget.sample(.25);
assert.deepEqual(ratios,[.5]);
frames(300,.029);
assert.deepEqual(ratios,[.5,.44,.38]);
frames(840,.016);
assert.deepEqual(ratios,[.5,.44,.38,.44,.5]);
console.log('PASS adaptive rendering');
