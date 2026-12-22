const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');

async function main(){
 const fixture=fs.readFileSync(path.join(__dirname,'tests-round-preparation-game.cjs'),'utf8'),cut=fixture.indexOf(' const h=harness();');assert.ok(cut>0);
 const mod=new Module(path.join(__dirname,'womb-fixture.cjs'),module);mod.filename=path.join(__dirname,'womb-fixture.cjs');mod.paths=Module._nodeModulePaths(__dirname);
 mod._compile(fixture.slice(0,cut)+'\nreturn {harness,copy};\n}\nmodule.exports=main;',mod.filename);
 const {harness,copy}=await mod.exports(),h=harness({realMap:true});h.reset();h.run("selectArena('womb');");
 const layout=await import('./public/womb-layout.js'),catalog=await import('./public/map.js');
 let passed=0,failed=0,walks=0;const near=(a,b,label,tolerance=.04)=>assert.ok(Math.abs(a-b)<=tolerance,`${label}: ${a} vs ${b}`);
 function check(name,fn){try{fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);}}
 function reset(){h.run(`clearCombatInput();clearBots();resetOrdinarySkills();online=null;onlinePlaying=false;exploring=true;mode='play';match.phase='live';match.roundTime=150;elapsed=10;map.bomberCollapse?.reset();Object.assign(player,{alive:true,hp:100,armor:0,crouch:0,vx:0,vz:0,vy:0,trcLadder:null,trafficLaunch:null,carMotion:null,dashTimer:0});player.kit=new DuelistKit({character:'nope'});`);}
 function walk(points,hz=60,radius=.34){reset();h.sandbox.points=points;h.sandbox.hz=hz;h.sandbox.walkRadius=radius;
  const result=copy(h.run(`(()=>{Object.assign(player,points[0]);let steps=0;for(const p of points.slice(1)){const dist=Math.hypot(p.x-player.x,p.z-player.z),n=Math.ceil(dist/(5.4/hz))+Math.ceil(hz*.6);for(let i=0;i<n;i++){const dx=p.x-player.x,dz=p.z-player.z,d=Math.hypot(dx,dz);if(d<.001)break;const scale=Math.min(1,5.4/hz/d);moveEntity(player,dx*scale,dz*scale,walkRadius);updateActorVertical(player,1/hz,walkRadius);steps++;}if(Math.hypot(player.x-p.x,player.z-p.z)>.045||Math.abs(player.y-p.y)>.06)return {ok:false,wanted:p,actual:{x:player.x,y:player.y,z:player.z},steps};}return {ok:true,steps};})()`));
  assert.ok(result.ok,JSON.stringify(result));walks++;
 }
 check('new catalog entry preserves all existing maps and provides four floors / twelve flights',()=>{
  assert.deepEqual(catalog.MAP_CATALOG.map(m=>m.id),['hashimoto','hirakata','trc','womb']);assert.equal(catalog.normalizeMapId('womb'),'womb');assert.equal(h.run('map.id'),'womb');assert.equal(h.run('map.ramps.length'),12);assert.deepEqual(copy(h.run('map.floors.map(f=>f.y)')),[0,3.6,7.2,10.8]);
 });
 check('all ten spawns and fourteen practice destinations have body clearance and real support',()=>{
  const points=copy(h.run('[...map.teamSpawns.attack,...map.teamSpawns.defend,...map.landmarks]'));
  for(const p of points){h.sandbox.probe=p;assert.ok(h.run('canStand(probe.x,probe.z,.4,probe.y)'),JSON.stringify(p));near(h.run('getZoneFloor(probe.x,probe.z,probe.y+.04)'),p.y,p.name||'spawn');}
 });
 check('each visible tread has smooth movement support and standing headroom at every storey',()=>{
  for(const r of layout.WOMB_STAIRS)for(const f of [.05,.25,.5,.75,.95]){
   const x=(r.minX+r.maxX)/2,z=r.minZ+(r.maxZ-r.minZ)*(r.direction===-1?1-f:f),y=r.base+r.height*f;h.sandbox.probe={x,z,y};
   // The capsule meets a real landing before its centre reaches the edge;
   // account for the same existing .22 m step used by actual movement.
   assert.ok(h.run(`(()=>{let feet=probe.y;for(const c of map.collision.query(probe.x,probe.z,.4)){const top=movementTop(c,probe.x,probe.z);if(!c.disabled&&top<=probe.y+.22&&map.collision.overlaps(c,probe.x,probe.z,.4))feet=Math.max(feet,top);}return canStand(probe.x,probe.z,.4,feet);})()`),JSON.stringify({id:r.id,f,y}));
   const hit=copy(h.run(`(()=>{const ray=new THREE.Raycaster(new THREE.Vector3(probe.x,probe.y+.24,probe.z),new THREE.Vector3(0,-1,0),0,.5);const hit=ray.intersectObject(map.world,true).find(h=>h.object.userData.solid);return hit?{y:hit.point.y}:null;})()`));assert.ok(hit,r.id+' visible floor');assert.ok(hit.y>=y-.005&&hit.y-y<=.19,JSON.stringify({id:r.id,y,hit}));
  }
 });
 check('both complete U stairs: up/down through all six floor connections at 20/60/144Hz',()=>{
  for(const radius of [.34,.4])for(const hz of [20,60,144])for(const core of [1,2])for(const floor of [1,2,3]){const route=layout.wombStairRoute(core,floor);walk(route,hz,radius);walk([...route].reverse(),hz,radius);}
 });
 check('both shafts connect 1F to 4F continuously, including turns at each storey',()=>{
  for(const core of [1,2]){const route=[1,2,3].flatMap(f=>layout.wombStairRoute(core,f));walk(route);walk([...route].reverse());}
 });
 check('approved entry routes and 3F loop can be walked with the BOT radius',()=>{
  for(const floor of layout.WOMB_PLAN)for(const route of floor.routes){const points=route.p.map(p=>layout.wombPoint(...p,layout.WOMB_LEVELS[floor.n-1]));walk(points,60,.4);}
 });
 check('stair returns block views of landings and flights and close terminal pockets',()=>{
  const rays=[],p=layout.wombPoint;
  for(const [core,[x]] of layout.WOMB_CORES.entries())for(const [f,y] of layout.WOMB_LEVELS.entries()){
   for(const z of [29.9,30.7,31.5])for(const eye of [1.05,1.55])for(const lane of [0,1]){
    const a=p(core?25.7:8.3,z,y+eye),cx=x+(lane?3.425:.975);
    for(const bz of [29.3,30.4])rays.push([a,p(cx,bz,y+eye)]);
    if(lane?f>0:f<3)for(const bz of [28.4,28.8])rays.push([a,p(cx,bz,y+eye+(lane?-1:1)*(29-bz)*1.8/3.4)]);
   }
   if(f===2||f===3&&core===0)for(const dx of [1,2,3])for(const eye of [1.05,1.55])
    rays.push([p(x+dx,23.1,y+eye),p(x+dx,24.8,y+.2)]);
  }
  h.sandbox.rays=rays;
  h.run(`for(const [a,b] of rays){
   if(map.collision.rayClear(a.x,a.y,a.z,b.x,b.y,b.z))throw Error('open stair sightline '+JSON.stringify([a,b]));
   const origin=new THREE.Vector3(a.x,a.y,a.z),dir=new THREE.Vector3(b.x,b.y,b.z).sub(origin);
   const ray=new THREE.Raycaster(origin,dir.clone().normalize(),0,dir.length());
   if(!ray.intersectObject(map.world,true).some(hit=>hit.object.userData.solid))throw Error('invisible blocker '+JSON.stringify([a,b]));
  }`);
  for(const [x,z] of layout.WOMB_CORES)for(const q of [p(x+1,z+.8,0),p(x+1,z+3,10.8)]){
   h.sandbox.pocket=q;
   assert.equal(h.run('canStand(pocket.x,pocket.z,.34,pocket.y,1.15)'),false,'crouched body in closed pocket');
  }
 });
 check('intact WOMB reuses its graph after a map switch',()=>{
  const first=h.run('arenaNavigation(map,map.bounds)');
  h.run("selectArena('hashimoto');selectArena('womb');");
  assert.equal(h.run('navigation===arenaNavigation(map,map.bounds)'),true);
  assert.equal(h.run('navigation')===first,true);
 });
 check('navigation reaches both sites from each side, without teleport edges or wall crossings',()=>{
  const result=copy(h.run(`(()=>{const out=[];for(const side of ['attack','defend'])for(const start of map.teamSpawns[side])for(const site of map.sites){const path=navigation.path(start.x,start.z,site.x,site.z,start.y,site.y);let p=start,clear=path.length>0;for(const q of path){clear&&=navigation.clearSegment(p.x,p.z,q.x,q.z,p.y,q.y);p=q;}out.push({side,start,site:site.id,count:path.length,clear,last:p});}return out;})()`));
  for(const r of result){assert.ok(r.clear,JSON.stringify(r));near(r.last.y,r.site==='A'?3.6:10.8,'site height');}
 });
 check('planting requires the declared floor; both zones have several clear destinations',()=>{
  for(const site of copy(h.run('map.sites'))){h.sandbox.site=site;assert.equal(h.run('isAtSiteHeight(site,site.y)'),true);assert.equal(h.run('isAtSiteHeight(site,0)'),false);for(const p of site.plantPositions){h.sandbox.probe=p;assert.ok(h.run('canStand(probe.x,probe.z,.45,probe.y)'));assert.ok(h.run('isInsideSite(site,probe.x,probe.z,{margin:.45})'));}}
 });
 check('actual movement follows generated 1F-to-4F routes, rather than just graph connectivity',()=>{
  for(const i of [0,1,4]){h.sandbox.spawnIndex=i;const points=copy(h.run('(()=>{const a=map.teamSpawns.attack[spawnIndex],b=map.sites[1];return [a,...navigation.path(a.x,a.z,b.x,b.z,a.y,b.y)];})()'));assert.ok(points.length>2,'nonempty route');walk(points,60,.4);}
 });
 check('walk-in gates have directed BOT routes, floor-safe exits and no reverse trigger',()=>{
  for(const gate of layout.WOMB_GATES){
   reset();h.sandbox.g=gate;
   const result=copy(h.run(`(()=>{
    const a=g.entry,b=g.exit;
    const route=navigation.path(a.x,a.z+1.2,b.x,b.z,a.y,b.y,true);
    Object.assign(player,a,{z:a.z+1.2,yaw:0,gateSeq:0});keys.add('KeyW');
    for(let i=0;i<60&&!player.gateSeq;i++)updatePlay(1/60);
    keys.clear();
    const arrived=player.gateSeq===1&&Math.hypot(player.x-b.x,player.y-b.y,player.z-b.z)<.01;
    const clear=canStand(player.x,player.z,.4,player.y),reverse=useWombGate(player);
    Object.assign(player,a,{y:a.y+3.6});const wrongFloor=useWombGate(player);
    Object.assign(player,a);match.phase='buy';const buy=useWombGate(player);match.phase='live';
    map.world.userData.bomberCollapsed=true;const collapsed=useWombGate(player);map.world.userData.bomberCollapsed=false;
    const sideX=Math.cos(g.exitWall.rotation||0),sideZ=-Math.sin(g.exitWall.rotation||0);
    for(const [i,s] of [0,-.95,.95].entries())makeBot({...b,x:b.x+s*sideX,z:b.z+s*sideZ},i,'red');
    const full=useWombGate(player);bots[1].alive=false;const room=useWombGate(player);
    return {route:route.some(step=>step.gate===g.id),arrived,clear,reverse,wrongFloor,buy,collapsed,full,room};
   })()`));
   assert.deepEqual(result,{route:true,arrived:true,clear:true,reverse:false,wrongFloor:false,buy:false,collapsed:false,full:false,room:true},gate.id);
  }
 });
 check('AI follows both gate routes from outside the trigger',()=>{
  for(const gate of layout.WOMB_GATES){
   reset();h.sandbox.g=gate;
   const result=copy(h.run(`(()=>{
    exploring=false;player.alive=false;makeBot({...g.entry,z:g.entry.z+2},0,'blue',{id:'blue-0',team:'blue',primary:'vandal',secondary:'classic'});
    const bot=bots[0],site=map.sites[g.to===2?0:1];Object.assign(match.spike,{status:'carried',carrier:player.id});
    updateBots.tactics={update:()=>({siteId:site.id,roles:new Map([[bot.id,{role:'entry',siteId:site.id,goal:g.exit}]])}),contacts:()=>[],investigation:()=>null,reset(){}};
    try{for(let i=0;i<140&&!bot.gateSeq;i++){elapsed+=.05;updateBots(.05);}return {uses:bot.gateSeq||0,y:bot.y};}
    finally{updateBots.tactics=null;}
   })()`));
   assert.equal(result.uses,1,gate.id);near(result.y,gate.exit.y,gate.id);
  }
 });
 check('off-grid turns keep a walkable first leg from the actual BOT position',()=>{
  for(const [x,z,y,bx,bz,by] of [[-9.95,2.149,10.8,0,18,7.2],[10.449,-2.127,3.6,2,18,7.2],[10.579,-.179,10.8,.1,-13.2,10.8]]){
   h.sandbox.from={x,z,y};h.sandbox.to={x:bx,z:bz,y:by};
   const points=copy(h.run(`(()=>{const points=navigation.path(from.x,from.z,to.x,to.z,from.y,to.y);let p=from;for(const q of points){if(!navigation.clearSegment(p.x,p.z,q.x,q.z,p.y,q.y))throw Error(JSON.stringify({p,q}));p=q;}return points;})()`));
   assert.ok(points.length);walk([{x,z,y},...points],60,.4);
  }
 });
 check('round preparation preserves 1F/3F starts, support and raised defender barrier',()=>{
  for(const side of ['attack','defend']){reset();h.sandbox.side=side;
   const result=copy(h.run(`(()=>{exploring=false;match=new MatchRules({startingSide:side});spawnRound(true);syncBuyBarrier();const y=player.y;updateActorVertical(player,1/20,.34);return {y,after:player.y,barrier:buyBarrier.position.y,bomber:match.spike.status,clear:canStand(player.x,player.z,.34,player.y)};})()`));
   near(result.y,side==='attack'?0:7.2,'round spawn');near(result.after,result.y,'floor support');near(result.barrier,result.y,'buy barrier');assert.equal(result.bomber,'dropped');assert.ok(result.clear);
  }
 });
 check('real BOT frames navigate from both 1F stair entries to B on 4F',()=>{
  for(const core of [1,2]){reset();h.sandbox.begin=layout.wombStairRoute(core,1)[0];
   const result=copy(h.run(`(()=>{exploring=false;player.alive=false;Object.assign(match.spike,{status:'carried',carrier:player.id});makeBot(begin,0,'blue',{id:'blue-0',team:'blue',primary:'vandal',secondary:'classic',armor:0,credits:0,kit:new DuelistKit({character:'nope'})});const bot=bots[0],site=map.sites[1];
    // Fix the strategic order so this checks the real follower, turns,
    // replanning, grounding and collision, independent of random A/B choice.
    updateBots.tactics={update:()=>({siteId:'B',roles:new Map([[bot.id,{role:'entry',siteId:'B',goal:site}]])}),contacts:()=>[],investigation:()=>null,reset(){}};
    let i=0;for(;i<1600;i++){elapsed+=.05;updateBots(.05);if(Math.hypot(bot.x-site.x,bot.y-site.y,bot.z-site.z)<.5)break;}updateBots.tactics=null;return {reached:i<1600,x:bot.x,y:bot.y,z:bot.z,seconds:i*.05};})()`));assert.ok(result.reached,JSON.stringify({core,...result}));near(result.y,10.8,'BOT reaches B floor');
  }
 });
 check('a BOT reloading on 4F finds cover on the current floor',()=>{
  reset();const r=copy(h.run(`(()=>{exploring=false;const site=map.sites[1];
   Object.assign(player,{x:site.x,y:site.y,z:site.z+1,team:'blue'});
   makeBot(site,0,'red',{id:'red-0',team:'red',primary:'vandal',secondary:'classic',armor:0,credits:0,kit:new DuelistKit({character:'nope'})});
   const b=bots[0];Object.assign(b,{aiWeapon:'vandal',aiAmmo:0,nextSkillAt:Infinity,target:player,think:100,reactionUntil:0,fire:0});b.group.rotation.y=0;
   for(let i=0;i<20&&!b.aiReload;i++){elapsed+=.05;updateBots(.05);}const p=b.reloadGoal;
   return {reload:b.aiReload,cover:p,walkable:!!p&&navigation.clearSegment(b.x,b.z,p.x,p.z,b.y,p.y)};})()`));
  assert.ok(r.reload>0&&r.walkable,JSON.stringify(r));near(r.cover.y,10.8,'cover floor');
 });
 check('practice HUD and four floor plans can render between named areas without stale floor state',()=>{
  reset();for(const y of layout.WOMB_LEVELS){h.sandbox.floorY=y;h.run(`player.y=floorY;updateHUD();drawMinimap($('minimap'));mapDisplayFloor=map.floorIndex(floorY)+1;drawMinimap($('large-minimap'),true);`);assert.match(h.run("$('zone').textContent"),new RegExp('^'+(layout.wombFloorIndex(y)+1)+'F'));}
 });
 check('4F cannot shoot into the atrium; 3F has only its bounded shooting window',()=>{
  const p=layout.wombPoint;h.sandbox.rays=[{a:p(25.7,21.7,12.4),b:p(17,21.8,5.2),clear:false},{a:p(11.9,21.8,8.8),b:p(18.3,21.8,5.2),clear:true},{a:p(11.9,20.1,8.8),b:p(18.3,20.1,5.2),clear:false}];
  for(const ray of copy(h.run('rays'))){h.sandbox.ray=ray;assert.equal(h.run('map.collision.rayClear(ray.a.x,ray.a.y,ray.a.z,ray.b.x,ray.b.y,ray.b.z)'),ray.clear,JSON.stringify(ray));}
  const top=copy(h.run(`(()=>{const ray=new THREE.Raycaster(new THREE.Vector3(0,8,-6),new THREE.Vector3(0,-1,0),0,2);const hit=ray.intersectObject(map.world,true).find(h=>h.object.userData.solid);return hit?hit.point.y:null;})()`));near(top,7.2,'visible top of the atrium baffle');
 });
 check('actual key-driven game frames climb a flight without jumping or losing headroom',()=>{
  reset();const r=layout.WOMB_STAIRS[0];h.sandbox.begin={x:(r.minX+r.maxX)/2,z:r.maxZ+.5,y:0};
  const result=copy(h.run(`(()=>{Object.assign(player,begin,{yaw:0,pitch:0});keys.add('KeyW');for(let i=0;i<30;i++){elapsed+=1/60;updatePlay(1/60);}keys.clear();return {x:player.x,y:player.y,z:player.z,clear:canStand(player.x,player.z,.34,player.y),start:begin};})()`));assert.ok(result.y>.45&&result.z<result.start.z-1,result+'');assert.ok(result.clear);
 });
 check('switching back to TRC / both stations retains the original catalog and floor metadata',()=>{
  for(const id of ['trc','hashimoto','hirakata']){h.sandbox.arenaId=id;h.run('selectArena(arenaId)');assert.equal(h.run("map.id||'hashimoto'"),id);assert.equal(h.run('!!map.floors'),false);}h.run("selectArena('womb')");assert.equal(h.run('map.floors.length'),4);
 });
 console.log(JSON.stringify({passed,failed,walks,audioOutput:0}));if(failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
