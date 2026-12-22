import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import * as T from './public/vendor/three.module.js';
import {createCollisionIndex} from './public/collision.js';
import {createTrcNavigation} from './public/trc-navigation.js';
import {createBotTactics,createInvestigationTurns} from './public/bot-tactics.js';
import {createMap} from './public/map.js';
import {createShaderWarmup} from './public/shader-warmup.js';
import {avatarPixels,installAvatarSurfaces} from './public/avatar-surfaces.js';

const read=name=>readFileSync(new URL('./public/'+name,import.meta.url),'utf8');
const game=read('game.js');

function checkTiles(id,data,onRepeat){
  const before={womb:82629,trc:110868,hashimoto:108684,hirakata:148251};
  // Three distinct, collinear positions in the original Blender exports.
  // Removing these faces changes coverage at seams after screen projection.
  const splitFaces={womb:188,trc:523,hashimoto:1508,hirakata:1054};
  const copies={hashimoto:[3,4],hirakata:[1,0],trc:[0,0],womb:[0,0]};
  const targets=[];
  let faces=0,splits=0,same=0,reverse=0,offset=4;
  for(let n=data.readUInt32LE(0);n>0;n--){
    const header=data.readUInt32LE(offset),vertices=header&0x7fffff,target=header>>>23;
    const count=data.readUInt32LE(offset+4);
    assert.ok(vertices>=3&&count>0&&count%3===0);
    if(target)targets.push(target);
    const headerOffset=offset,seen=new Map();
    const start=offset+8;
    offset=start+vertices*12;
    for(let k=0;k<count;k+=3,offset+=12){
      const a=data.readUInt32LE(offset),b=data.readUInt32LE(offset+4),c=data.readUInt32LE(offset+8);
      assert.ok(Math.max(a,b,c)<vertices,'triangle references a removed vertex');
      // Rotate to the lowest index without losing winding. Indices are local to this tile.
      const [u,v,w]=a<=b&&a<=c?[a,b,c]:b<=c?[b,c,a]:[c,a,b];
      const key=u+','+Math.min(v,w)+','+Math.max(v,w);
      if(seen.has(key)){
        const flipped=seen.get(key)!==(v<w);
        if(flipped)reverse++;else same++;
        onRepeat?.(headerOffset,offset,flipped);
      }else seen.set(key,v<w);
      const p=start+a*12,q=start+b*12,r=start+c*12;
      const x=data.readInt16LE(p),y=data.readInt16LE(p+2),z=data.readInt16LE(p+4);
      const dx=data.readInt16LE(q)-x,dy=data.readInt16LE(q+2)-y,dz=data.readInt16LE(q+4)-z;
      const ux=data.readInt16LE(r)-x,uy=data.readInt16LE(r+2)-y,uz=data.readInt16LE(r+4)-z;
      if(dx*uy!==dy*ux||dy*uz!==dz*uy||dz*ux!==dx*uz)continue;
      assert.ok((dx||dy||dz)&&(ux||uy||uz)&&(dx!==ux||dy!==uy||dz!==uz),'coincident positions');
      splits++;
    }
    faces+=count/3;
  }
  assert.equal(offset,data.length);
  assert.deepEqual([same,reverse],copies[id],'preserve repeated faces and winding');
  assert.equal(splits,splitFaces[id],'preserve collinear split faces');
  assert.deepEqual(targets.sort((a,b)=>a-b),id==='hirakata'?Array.from({length:41},(_,i)=>i+1):[]);
  assert.ok(faces>0&&faces<before[id],id+' exceeds the original export budget');
  return faces;
}
const tiles=id=>gunzipSync(readFileSync(new URL('./public/architecture/'+id+'.bin',import.meta.url)));

function checkRoutes(make){
  const bounds={minX:-6,maxX:6,minZ:-6,maxZ:6};
  const wall={kind:'wall',minX:-.5,maxX:.5,minZ:-3,maxZ:3,base:0,height:3};
  const base={...bounds,kind:'surface',base:-.2,height:0};
  const crate={kind:'cover',minX:-3,maxX:-2,minZ:-2,maxZ:2,base:0,height:2,disabled:true};
  const colliders=[wall,base,crate];
  const collision=createCollisionIndex(colliders);
  let calls=0;
  const gates=[{id:'lift',entry:{x:-4.5,y:0,z:-.5},exit:{x:3.5,y:0,z:-.5}}];
  const map={bounds,world:{userData:{}},colliders,collision,rebuilt:true,gates,
    walkHeights(){calls++;return [0];},ductAt(){return false;}};
  const nav=make(map,{ladders:[]});
  const route=()=>nav.path(-4,0,4,0);
  const a=route();
  assert.ok(a.length>1);
  const expected=structuredClone(a);
  a[0].x=99;a.shift();calls=0;
  const next=route();
  next[0].x=77;next.pop();
  assert.deepEqual(route(),expected);
  assert.equal(calls,0);
  assert.ok(nav.path(-4,0,4,0,0,0,true).some(p=>p.gate==='lift'));
  assert.deepEqual(route(),expected,'a shortcut must not leak into ungated paths');
  assert.equal(nav.clearSegment(-4,0,-1,0),true);
  crate.disabled=false;collision.invalidate();
  assert.equal(nav.clearSegment(-4,0,-1,0),false);
  calls=0;route();assert.ok(calls>0);
  map.world.userData.bomberCollapsed=true;
  assert.equal(route().length,1);
  map.world.userData.bomberCollapsed=false;crate.disabled=true;collision.invalidate();
  assert.deepEqual(route(),expected);
}

function checkPickup(create){
  const sites=[{id:'A',x:12,z:0},{id:'B',x:-12,z:0}];
  let calls=0;
  const navigation={path(ax,az,x,z){calls++;return [{x,y:0,z}];},nearest:(x,z,y)=>({x,z,y})};
  const tactics=create({navigation,sites,spreadRoutes:true,lanes:[{points:[[1,2]]}]});
  const actors=['blue','red'].map((team,index)=>({team,id:team+'-0',x:0,z:index?-10:10,index,alive:true}));
  const spike={status:'dropped',x:0,z:8};
  const plan=tactics.update({actors,spike,attackerTeam:'blue',defenderTeam:'red',now:1});
  const original=structuredClone(actors),roles=JSON.stringify([...plan.roles]);
  calls=0;
  tactics.primePickup(plan,actors,spike,1.02,1);
  assert.equal(calls,0);
  for(let i=0;i<4;i++)tactics.primePickup(plan,actors,spike,1.25+i*.03,2);
  assert.equal(calls,1);
  tactics.primePickup(plan,actors,spike,1.42,3);
  assert.equal(calls,2);
  tactics.primePickup(plan,actors,{...spike,status:'planted'},1.46,4);
  tactics.reset(2);tactics.primePickup(plan,actors,spike,1.5,5);
  assert.equal(calls,2);
  assert.deepEqual(actors,original);
  assert.equal(JSON.stringify([...plan.roles]),roles);
}

function checkListeners(factory){
  const turns=factory();
  const listeners=Array.from({length:9},(_,id)=>({id,alive:true}));
  // Include a second simulation substep in each of nine 30 Hz frames.
  const served=new Set();
  for(let frame=0;frame<9;frame++){
    let grants=0;
    for(let substep=0;substep<2;substep++)for(const actor of listeners){
      if(turns.claim(actor,frame)){grants++;served.add(actor.id);}
    }
    assert.equal(grants,1);
  }
  assert.equal(served.size,9);
  turns.reset();
  assert.ok(turns.claim(listeners[8],8));
  for(const bot of listeners.slice(0,3))assert.ok(!turns.claim(bot,8));
  listeners[0].alive=false;listeners[1].remoteId=1;
  assert.ok(turns.claim(listeners[2],9));
}

function checkBuy(code,lanes=[]){
  const actors=[{id:'blue-1',x:1,z:10,team:'blue',alive:true},{id:'red-1',x:1,z:-10,team:'red',alive:true}];
  const before=structuredClone(actors);
  const requests=[];
  const source=code.slice(code.indexOf('function openingMoves()'),code.indexOf('function updateBots(dt)'));
  const game={bots:actors,player:{id:'player',x:0,z:10,team:'blue',alive:true},
    match:{round:1,attackerTeam:'blue',defenderTeam:'red',roundTime:100,spike:{status:'dropped',x:0,z:7}},
    map:{rebuilt:true,gates:[],sites:[{id:'A',x:3,z:1},{id:'B',x:-3,z:-1}],teamSpawns:{attack:[actors[0]],defend:[actors[1]]},lanes},
    navigation:{path(...p){requests.push(p);return [{x:p[2],z:p[3]}];},nearest:(x,z,y)=>({x,y,z})},previous:1};
  game.newBotTactics=()=>createBotTactics({navigation:game.navigation,sites:game.map.sites});
  vm.runInNewContext(source,game);
  const warm=game.prewarmBotRoutes;
  warm();
  for(let i=0;i<5;i++)warm();
  assert.equal(requests.length,1,'one ordinary job per rendered frame');
  for(let i=0;i<28+3*lanes.length;i++){game.previous++;warm();}
  assert.ok(requests.some(r=>r[6]===true),'also prime movement with gates enabled');
  assert.ok(requests.every(r=>r.slice(0,6).every(Number.isFinite)),'all opening jobs need finite endpoints');
  for(const lane of lanes){
    const p=lane.points[Math.floor(lane.points.length/2)];
    assert.ok(requests.some(([x,z,,,y])=>x===p.x&&z===p.z&&y===(p.y||0)),'lane to site');
    assert.ok(requests.some(([,,x,z,,y])=>x===p.x&&z===p.z&&y===(p.y||0)),'pickup to lane');
  }
  assert.equal(warm.state.queue.length,0);
  game.match={...game.match};warm();
  assert.ok(warm.state.queue.length>0,'a new match can also start at round one');
  assert.deepEqual(actors,before);
}

async function checkLoading(code){
  const src=code.slice(code.indexOf('let preparingMenu='),code.indexOf('// A read-only snapshot'));
  for(const first of ['click','timeout','ready','error','guest','no-warmup']){
    let resolve,reject,timer,active=false;
    const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail;});
    const button=new EventTarget();
    const view={loading:true};
    const env={mode:'menu',initialPrograms:first==='no-warmup'?null:promise,
      $:id=>id==='loading-continue'?button:{},setVisible:(id,on)=>{view[id]=on;},
      setTimeout(fn,ms){assert.equal(ms,4500);timer=fn;active=true;return 17;},
      clearTimeout(id){assert.equal(id,17);active=false;}};
    vm.runInNewContext(src,env);
    if(!env.initialPrograms){assert.equal(view.loading,false);assert.equal(active,false);continue;}
    assert.ok(view.loading&&view['loading-continue']&&active);
    const click=()=>button.dispatchEvent(new Event('click'));
    if(first==='guest')env.mode='play';
    if(first==='click')click();
    else if(first==='timeout'){active=false;timer();}
    else if(first==='error')reject(new Error('compile failed'));
    else resolve();
    await Promise.resolve();
    assert.equal(view.loading,first==='guest','only the initial menu owns this screen');
    assert.equal(view['loading-continue'],false);
    assert.equal(active,false,'completed loading must cancel the 4.5 s timer');
    // Simulate a previously queued callback racing the next loading screen.
    env.mode='menu';view.loading=true;
    timer();click();resolve();await Promise.resolve();
    assert.equal(view.loading,true,'a stale completion cannot dismiss a later screen');
  }
}

async function checkWarmup(factory){
  const scene=new T.Scene(),bots=new T.Group(),camera=new T.Camera(),anchors=new T.Group();
  const hidden=new T.Mesh();hidden.visible=false;bots.add(hidden);scene.add(bots);
  const calls=[];
  const renderer={compileAsync(root,cam,target){
    calls.push({root,target,visible:hidden.visible,culled:hidden.frustumCulled,anchor:anchors.parent});
    return Promise.resolve();
  }};
  const warm=factory({renderer,scene,bots,camera,anchors});
  await warm.request('initial');
  await warm.request('round');
  assert.equal(calls[0].root,scene);
  assert.equal(calls[1].root,bots);
  assert.equal(calls[1].target,scene);
  assert.ok(calls[1].visible&&!calls[1].culled&&!calls[1].anchor);
  assert.ok(!hidden.visible&&hidden.frustumCulled&&!anchors.parent);
  warm.request('arena');await warm.request('round');
  assert.equal(calls[2].root,scene,'a pending map change has priority');
}

function checkSize(code){
  const f=code.slice(code.indexOf('function resize(){'),code.indexOf("window.addEventListener('resize',resize)"));
  const sizes=[];
  const env={resetMouseLook(){},resolutionBudget:null,renderer:{setSize(...args){sizes.push(args);}},
    innerWidth:1920,innerHeight:1080,devicePixelRatio:2,fixed720:true,camera:{updateProjectionMatrix(){}}};
  vm.runInNewContext(f,env);env.resize();env.innerWidth=1440;env.resize();
  assert.deepEqual(sizes,[[1280,720,false],[1280,720,false]]);
  assert.equal(env.camera.aspect,1440/1080);
  env.fixed720=false;env.resize();assert.deepEqual(sizes.at(-1),[1440,1080]);
}

async function modified(file,from,to){
  const src=read(file);assert.ok(src.includes(from));
  const body=src.replace(from,to).replaceAll("from './","from '"+new URL('./public/',import.meta.url));
  return import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'));
}
if(process.argv.includes('--negative')){
  const assertion={name:'AssertionError'};
  await assert.rejects(()=>checkLoading(game.replace('clearTimeout(menuTimeout);','')),assertion);
  await assert.rejects(()=>checkLoading(game.replace('if(!preparingMenu)return;','')),assertion);
  assert.throws(()=>checkBuy(game,[{points:[[1,2,3]]}]),assertion);
  const brokenTile=tiles('hirakata');
  brokenTile.writeUInt32LE(0xffffffff,brokenTile.length-4);
  assert.throws(()=>checkTiles('hirakata',brokenTile),assertion);
  const coincident=tiles('womb');
  const firstIndex=12+(coincident.readUInt32LE(4)&0x7fffff)*12;
  coincident.writeUInt32LE(coincident.readUInt32LE(firstIndex),firstIndex+4);
  assert.throws(()=>checkTiles('womb',coincident),/coincident positions/);
  for(const id of ['hashimoto','hirakata']){
    const original=tiles(id),removed=new Set();
    checkTiles(id,original,(header,at,flipped)=>{
      if(removed.has(flipped))return;
      removed.add(flipped);
      const less=Buffer.concat([original.subarray(0,at),original.subarray(at+12)]);
      less.writeUInt32LE(original.readUInt32LE(header+4)-3,header+4);
      assert.throws(()=>checkTiles(id,less),/preserve repeated faces and winding/);
    });
    assert.equal(removed.size,id==='hashimoto'?2:1);
  }
  const mergedTargets=tiles('hirakata');
  mergedTargets.writeUInt32LE((mergedTargets.readUInt32LE(4)&0x7fffff)|(42<<23),4);
  assert.throws(()=>checkTiles('hirakata',mergedTargets),assertion);
  for(const [a,b] of [['complete.clear();',''],['return saved.map(p=>({...p}))','return saved'],
    ['useGates&&gateEdges.size?1:0','0']])
  {
    const nav=await modified('trc-navigation.js',a,b);
    assert.throws(()=>checkRoutes(nav.createTrcNavigation),assertion);
  }
  const bad=await modified('bot-tactics.js','pickup.frame===frame||','');
  assert.throws(()=>checkPickup(bad.createBotTactics),assertion);
  for(const [from,to] of [['frame!==stamp','true'],['||!entry.alive||entry.remoteId','']]){
    const broken=await modified('bot-tactics.js',from,to);
    assert.throws(()=>checkListeners(broken.createInvestigationTurns),assertion);
  }
  assert.throws(()=>checkBuy(game.replace('if(state.frame===previous)return;','')),assertion);
  assert.throws(()=>checkSize(game.replace('1280,720,false','1280,720,true')),assertion);
  const scope=await modified('shader-warmup.js','&&!full?bots','?bots');
  await assert.rejects(()=>checkWarmup(scope.createShaderWarmup),assertion);
  console.log('PASS detects stale loading, invalid routes, broken mesh data, pickup and buy bursts, resized CSS and lost scene requests');
}else{
  await checkLoading(game);
  checkRoutes(createTrcNavigation);checkPickup(createBotTactics);checkListeners(createInvestigationTurns);checkBuy(game);
  checkSize(game);await checkWarmup(createShaderWarmup);
  const data=gunzipSync(readFileSync(new URL('./public/avatar-surfaces.bin',import.meta.url)));
  installAvatarSurfaces(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  const name='Renko surface / yellow spiral eyes';
  const fail=()=>assert.fail('unexpected repaint');
  assert.equal(avatarPixels(name,512,fail).length,512*512*4);
  assert.throws(()=>installAvatarSurfaces(data.buffer.slice(data.byteOffset,data.byteOffset+31)));
  assert.equal(avatarPixels(name,512,fail).length,512*512*4);
  assert.deepEqual([...avatarPixels(name,1,(d)=>d.fill(42))],[42,42,42,42]);
  console.log('PASS immutable cached paths, invalidation, pickup pacing, buy rehearsal, 720p, shader scopes and avatar bake');
  const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  const {createTrcNavigation:reference}=await modified('trc-navigation.js','if(map.rebuilt)for(const c of solids)','if(false)for(const c of solids)');
  for(const id of ['womb','trc','hashimoto','hirakata']){
    console.log('PASS',id,checkTiles(id,tiles(id)),'triangles, valid indices and destruction groups');
    const map=createMap(T,new T.Scene(),id+'-v3');
    assert.ok(map.lanes.length>0);
    checkBuy(game,map.lanes);
    const opts={ladders:map.ladders,maxNeighbourRise:.72};
    const nav=createTrcNavigation(map,opts),slow=reference(map,opts);
    assert.equal(nav.nodeCount,slow.nodeCount);
    for(const {id:gate,entry:a,exit:b} of map.gates||[]){
      const route=allowed=>nav.path(a.x,a.z,b.x,b.z,a.y,b.y,allowed);
      const walking=route(false);
      assert.ok(walking.length&&!walking.some(p=>p.gate));
      assert.ok(route(true).some(p=>p.gate===gate));
      assert.deepEqual(route(false),walking);
    }
    let count=0;
    for(const spawn of [...map.teamSpawns.attack,...map.teamSpawns.defend]){
      for(const to of [...map.landmarks,...map.sites.flatMap(s=>s.plantPositions)]){
        const args=[spawn.x,spawn.z,to.x,to.z,spawn.y,to.y,!!map.gates&&count%2===0];
        assert.deepEqual(nav.path(...args),slow.path(...args));
        count++;
      }
    }
    console.log('PASS',id,count,'paths match the exact floor sampler');
  }
}
