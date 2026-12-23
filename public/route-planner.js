// One active map. Keep the exact synchronous solver for urgent decisions,
// cold workers, dynamic damage, legacy layouts and late replies.
let current;
export function preparePlanner(map,nav,match,Factory=globalThis.Worker){
 const bake=map.routeBake;
 if(!Factory||!bake||!nav.known||map.world.userData.bomberCollapsed)return;
 if(current?.nav!==nav){
  current?.close();
  current=makePlanner(map,nav,Factory);
 }
 current.begin(match);
}
export function makePlanner(map,nav,Factory){
 const {bounds,colliders,ramps,ladders,ducts,routeBake}=map;
 const jobs=new Map(),pending=new Map();
 const anchors=new Map();
 let worker,ready=false,sequence=0,round,session,revision;
 const counts={sent:0,used:0,late:0,discarded:0,failed:0,reused:0};
 nav.workerStats=counts;
 function drop(bot){
  const job=jobs.get(bot);
  if(job)pending.delete(job.token);
  jobs.delete(bot);
 }
 function close(){
  worker?.terminate();worker=null;ready=false;jobs.clear();pending.clear();anchors.clear();
  nav.planLeg=null;
 }
 function fail(){counts.failed++;close();}
 function begin(match){
  if(session===match&&round===match.round)return;
  session=match;round=match.round;
  jobs.clear();pending.clear();anchors.clear();
  if(worker&&revision===map.collision.revision)return;
  close();
  if(map.destruction&&[...map.destruction.damageable].some(c=>!colliders.includes(c)||c.disabled))return;
  revision=map.collision.revision;
  try{
   const w=worker=new Factory(new URL('./route-worker.js',import.meta.url),{type:'module'});
   w.onerror=w.onmessageerror=()=>{if(w===worker)fail();};
   w.onmessage=({data})=>{
    if(w!==worker)return;
    if(data.ready){ready=true;return;}
    const job=pending.get(data.token);
    if(job){job.points=data.points;pending.delete(data.token);}
   };
   w.postMessage({map:{bounds,colliders,ramps,ladders,ducts,routeBake,breakable:!!map.destruction}});
   nav.planLeg=leg;
  }catch{fail();}
 }
 function leg(bot,safe,intent,now){
  if(!ready)return;
  if(map.collision.revision!==revision||map.world.userData.bomberCollapsed){close();return;}
  // Resolve the latest goal on the main thread. Never defer a rescue or
  // combat reaction, and never run a stale special traversal while waiting.
  if(bot.target||['bus-escape','urgent','defuse','recover','plant','reload','team-follow'].includes(intent)){
   anchors.delete(bot);drop(bot);return;
  }
  const args=[bot.x,bot.z,safe.x,safe.z,bot.y||0,safe.y||0,!!map.gates];
  const job=jobs.get(bot);
  if(job){
   const a=job.args;
   if(intent!==job.intent||Math.hypot(a[2]-args[2],a[3]-args[3],a[5]-args[5])>.05||
      Math.hypot(a[0]-args[0],a[1]-args[1],a[4]-args[4])>.45){
    drop(bot);counts.discarded++;return;
   }
   if(now-job.time>90){drop(bot);counts.late++;return;}
   if(!job.points)return null;
   drop(bot);
   const first=job.points[0];
   if(a[0]!==args[0]||a[1]!==args[1]||a[4]!==args[4]){
    if(!first||first.gate||first.drop||first.ladder||
       !nav.clearSegment(bot.x,bot.z,first.x,first.z,args[4],first.y)){counts.discarded++;return;}
   }
   counts.used++;
   if(intent==='anchor'&&job.points.length>1&&first&&!first.gate&&!first.drop&&!first.ladder&&!first.recoverOrigin)
    anchors.set(bot,{args,first,path:job.points,time:now});
   return job.points;
  }
  // Body contact can invalidate the walking timer every tick even though
  // the static route is unchanged. Keep trying this ordinary walking leg
  // through the normal movement and collision checks for at most 80 ms.
  const last=anchors.get(bot);
  if(last){
   const a=last.args;
   if(intent==='anchor'&&bot.pathIntent===intent&&bot.path===last.path&&bot.path[0]===last.first&&
      bot.path.length>1&&now>=last.time&&now-last.time<80&&a[2]===args[2]&&a[3]===args[3]&&
      a[5]===args[5]&&a[4]===args[4]&&Math.hypot(bot.x-a[0],bot.z-a[1])<.6){
    counts.reused++;
    return bot.path;
   }
   anchors.delete(bot);
  }
  if(!bot.path?.length&&bot.pathIntent===intent&&bot.goal&&Math.hypot(bot.goal.x-safe.x,bot.goal.z-safe.z)<.05)return;
  if(nav.known(...args)||Math.hypot(args[2]-args[0],args[3]-args[1],args[5]-args[4])<4)return;
  const token=++sequence,request={args,token,time:now,intent};
  pending.set(token,request);jobs.set(bot,request);
  try{worker.postMessage({token,args});counts.sent++;return null;}
  catch{fail();}
 }
 return {nav,begin,close};
}
