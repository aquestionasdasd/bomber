const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');

// The strategic destinations are fixed so that holding an angle, changing
// objectives and combat cannot masquerade as a path-following stall.
function runRoutes(){
 selectArena(arena);clearBots();resetOrdinarySkills();clearCombatInput();
 onlinePlaying=false;exploring=false;mode='play';match.phase='live';elapsed=10;player.alive=false;
 Object.assign(match.spike,{status:'carried',carrier:player.id});
 const team=side==='attack'?match.attackerTeam:(match.attackerTeam==='blue'?'red':'blue');
 let seed=42;Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
 const roles=new Map(),tracks=[];
 destinations.forEach((name,i)=>{
  const goal=map.landmarks.find(l=>l.id===name),spawn=map.teamSpawns[side][i];
  if(!goal)throw Error('unknown destination '+name);
  makeBot(spawn,i,team,{id:team+'-'+i,team,primary:'vandal',secondary:'classic',kit:new DuelistKit({character:'nope'})});
  const bot=bots.at(-1);roles.set(bot.id,{role:'entry',siteId:'A',urgent:true,goal});
  tracks.push({bot,goal,name,x:bot.x,y:bot.y,z:bot.z,lastMove:0});
 });
 updateBots.tactics={update:()=>({siteId:'A',roles}),contacts:()=>[],investigation:()=>null};
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
 try{
  for(let i=1;i<=90*hz;i++){
   const t=i/hz;elapsed+=1/hz;updateBots(1/hz);
   for(const track of tracks){
    if(track.arrived)continue;
    const b=track.bot;
    if(dist(b,track.goal)<.65){track.arrived=t;continue;}
    if(dist(b,track)>.30){Object.assign(track,{x:b.x,y:b.y,z:b.z,lastMove:t});}
    if(t-track.lastMove>6)throw Error('stationary en route to '+track.name+' at '+JSON.stringify([b.x,b.y,b.z]));
   }
   if(tracks.every(track=>track.arrived))break;
  }
  return tracks.map(t=>({goal:t.name,arrived:t.arrived||0}));
 }finally{updateBots.tactics=null;}
}

(async()=>{
 const fixture=fs.readFileSync(path.join(__dirname,'tests-round-preparation-game.cjs'),'utf8'),cut=fixture.indexOf(' const h=harness();');assert.ok(cut>0);
 const mod=new Module(path.join(__dirname,'venue-route-fixture.cjs'),module);mod.paths=Module._nodeModulePaths(__dirname);
 mod._compile(fixture.slice(0,cut)+'\n return harness;}module.exports=main;',mod.id);
 const harness=await mod.exports(),h=harness({realMap:true});h.reset();
 for(const version of process.argv.includes("--rebuild")?["-v3"]:["-v2",""])for(const hz of [20,60])for(const [arena,side,destinations]of [
  ['womb','attack',['a','b','bar','balcony','s2-3']],
  ['womb','defend',['b','a','bar','s1-1','s2-4']],
  ['trc','attack',['a','b','mid','a-vestibule','b-vestibule']],
  ['trc','defend',['a','b','upper-mid','stage','backstage']],
  ...version==='-v3'?[
   ['hashimoto','attack',['a','b','bridge','west','east']],
   ['hashimoto','defend',['a','b','bridge','taxi','west']],
   ['hirakata','attack',['a','b','bridge','rotary','sky']],
   ['hirakata','defend',['a','b','mid','sky','bridge']]
  ]:[]
 ]){
  Object.assign(h.sandbox,{arena:arena+version,side,hz,destinations});
  const result=h.run('('+runRoutes.toString()+')()');
  assert.ok(result.every(t=>t.arrived>0),JSON.stringify({arena,side,hz,result}));
  console.log('PASS',arena+version,side,hz+'Hz',result.map(t=>t.goal+' '+t.arrived.toFixed(1)+'s').join(', '));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
