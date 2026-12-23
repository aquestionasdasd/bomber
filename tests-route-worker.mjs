import assert from 'node:assert/strict';
import {makePlanner} from './public/route-planner.js';
let w;
class Mock {
 constructor(){w=this;}
 postMessage(data){this.sent=data}
 terminate(){this.closed=true;}
 reply(points,token=this.sent.token){this.onmessage({data:{token,points}})}
}
const map={world:{userData:{}},collision:{revision:1},colliders:[]};
const nav={known:()=>false,clearSegment:()=>true};
const planner=makePlanner(map,nav,Mock);
const match={round:1},bot={x:0,z:1},goal={x:10,z:1},leg=(t,intent='search')=>nav.planLeg(bot,goal,intent,t);
planner.begin(match);
assert.equal(leg(0),undefined);
w.onmessage({data:{ready:true}});
assert.equal(leg(1),null);
const token=w.sent.token;
assert.equal(leg(2,'urgent'),undefined);
w.reply([{gate:'invalid'}],token);
assert.equal(leg(3),null);
assert.equal(leg(110),undefined);
assert.equal(leg(120),null);
bot.x+=.1;
w.reply([{gate:'lift'}]);
assert.equal(leg(125),undefined);
assert.equal(leg(126),null);
w.reply([{x:3,z:1,y:0}]);
assert.deepEqual(leg(130),[{x:3,z:1,y:0}]);
assert.equal(leg(140),null);
match.round++;
const stale=w.sent.token;
planner.begin(match);
assert.equal(leg(141),null);
w.reply([{x:-20}],stale);
assert.equal(leg(148),null);
map.collision.revision++;
w.reply([{gate:'lift'}]);
assert.equal(leg(150),undefined);
assert.equal(w.closed,true);
planner.begin({round:1});w.onerror();
assert.equal(nav.planLeg,null);
assert.equal(nav.workerStats.failed,1);
console.log('PASS route worker cancellation, deadlines, special traversal, round and collision revision');

const {fetchArchitecture}=await import('./public/architecture.js');
const original=globalThis.fetch;
try{
 let cancelled=false;
 globalThis.fetch=(url,opts)=>url.pathname.includes('.routes.')?new Promise(()=>{
  opts.signal.addEventListener('abort',()=>{cancelled=true;});
 }):Promise.resolve(new Response(new Uint8Array(4)));
 await fetchArchitecture('trc');
 assert.ok(cancelled);
}finally{globalThis.fetch=original;}
console.log('PASS optional routing fetch deadline');
