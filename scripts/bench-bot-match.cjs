// Run from any directory: node scripts/bench-bot-match.cjs <map> [seed] [frames]
// The repository's silent VM uses real match logic, models and map collisions;
// its WebGL renderer is inert. Frame times here are CPU update times, not FPS.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const [stage='womb',seedArg='7',framesArg='1500']=process.argv.slice(2),seed=Number(seedArg),frames=Number(framesArg);
// Executed only inside the isolated VM, never in the game bundle.
function openingProfile(){
  let metrics={},state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const wrap=(key,fn)=>Object.assign(function(...args){const t=clock();try{return fn.apply(this,args);}finally{metrics[key]=(metrics[key]||0)+clock()-t;}},fn);
  makeBot=wrap('makeBot',makeBot);createNavigation=wrap('buildGraph',createNavigation);spawnRound=wrap('spawn',spawnRound);
  updateBots=wrap('bots',updateBots);updateTeamAbilities=wrap('teamAbilities',updateTeamAbilities);updatePlayerShotModel=wrap('shotModel',updatePlayerShotModel);
  const rows=[];
  function sample(phase,fn){metrics={};const t=clock();fn();rows.push({phase,wallMs:+(clock()-t).toFixed(2),inclusiveMs:Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,+v.toFixed(2)]))});}
  $('map-select').value=stage;$('agent-select').value='nope';$('match-format').value='standard';
  sample('enter and spawn',()=>startGame());navigation.path=wrap('path',navigation.path);
  sample('first buy update',()=>updatePlay(1/60));for(let i=0;i<240;i++)updatePlay(1/60);
  sample('start live command',()=>startRound());sample('first live update',()=>updatePlay(1/60));sample('second live update',()=>updatePlay(1/60));
  const previous=new Set(bots.map(bot=>bot.visual));
  match.round++;match.phase='buy';
  sample('same roster respawn',()=>spawnRound(false));
  rows.at(-1).reusedModels=bots.filter(bot=>previous.has(bot.visual)).length;
  selectArena(stage==='hashimoto'?'trc':'hashimoto');sample('return to map',()=>selectArena(stage));
  return {stage,rows};
}
async function main(){
  if(!['womb','hashimoto','trc','hirakata'].includes(stage)||!Number.isSafeInteger(seed)||!Number.isSafeInteger(frames)||frames<1)throw Error('Expected: <map> [integer seed] [positive frame count]');
  const root=path.resolve(__dirname,'..'),fixture=fs.readFileSync(path.join(root,'tests-round-preparation-game.cjs'),'utf8');
  const cut=fixture.indexOf(' const h=harness();');if(cut<0)throw Error('Match fixture entry point missing');
  const mod=new Module(path.join(root,'bench-bot-match-fixture.cjs'),module);mod.filename=mod.id;mod.paths=Module._nodeModulePaths(root);
  mod._compile(fixture.slice(0,cut)+'\nreturn harness;} module.exports=main;',mod.filename);
  const harness=await mod.exports(),game=harness({realMap:true});Object.assign(game.sandbox,{stage,seed,frames,clock:()=>performance.now()});
  let state=seed;const original=Math.random;
  try{
    Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    if(process.argv.includes('--opening')){console.log(JSON.stringify(game.run('('+openingProfile.toString()+')()')));return;}
    const result=game.run(`(()=>{let state=seed;Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      $('map-select').value=stage;$('agent-select').value='nope';$('match-format').value='standard';startGame();startRound();
      let queries=0,reads=0,paths=0;const query=map.collision.query,events=ordinarySkills.events,route=navigation.path,times=[];
      map.collision.query=(...args)=>(queries++,query(...args));ordinarySkills.events=(...args)=>(reads++,events(...args));navigation.path=(...args)=>(paths++,route(...args));
      const start=clock();for(let i=0;i<frames;i++){const t=clock();updatePlay(1/60);times.push(clock()-t);}const total=clock()-start;
      times.sort((a,b)=>a-b);const pct=q=>+times[Math.floor(frames*q)].toFixed(2);
      return {stage,seed,frames,bots:bots.length,phase:match.phase,totalMs:+total.toFixed(1),p95Ms:pct(.95),p99Ms:pct(.99),maxMs:+times.at(-1).toFixed(2),over60Hz:times.filter(t=>t>1000/60).length,queries,reads,paths};})()`);
    console.log(JSON.stringify(result));
  }finally{Math.random=original;}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
