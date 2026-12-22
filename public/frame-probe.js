// Optional, local-only measurements. All allocation, sorting and conversion to
// absolute times happen at setup or on explicit reads, never on the hot path.
const HALF=2048, EARLY_MS=8000;
const RAF=0, BEGIN=1, DRAW=2, SUBMIT=3, END=4, BOT=5, PATHS=6, PATH_MS=7, LONGEST=8,
  CALLS=9, LINKS=10, LINK_MS=11, GPU=12, INPUT=13, INTERVAL=14, STRIDE=15;
const columns=['raf','begin','draw','submit','end','botMs','paths','pathMs','pathMaxMs',
  'drawCalls','links','linkMs','gpuMs','inputTime','intervalMs'];

// Queries are never waited on. A late result must still belong to the original
// frame, even if the ring has wrapped or another round has begun.
function gpuTimer(gl,rows){
  const ext=gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
  if(!ext)return null;
  const count=16,queries=[],slots=new Int32Array(count),stamps=new Float32Array(count);
  let head=0,pending=0,open=false;
  function dispose(){
    for(const q of queries)gl.deleteQuery(q);
    queries.length=0;
  }
  for(let i=0;i<count;i++){
    const q=gl.createQuery();
    if(!q){dispose();return null;}
    queries.push(q);
  }
  function invalidate(){slots.fill(-1);}
  function poll(){
    if(!pending)return;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT))invalidate();
    while(pending&&gl.getQueryParameter(queries[head],gl.QUERY_RESULT_AVAILABLE)){
      const slot=slots[head];
      if(slot>=0&&rows[slot+BEGIN]===stamps[head]){
        rows[slot+GPU]=gl.getQueryParameter(queries[head],gl.QUERY_RESULT)/1e6;
      }
      head=(head+1)%count;pending--;
    }
  }
  function start(){
    if(pending===count||gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY))return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT,queries[(head+pending)%count]);
    open=true;
  }
  function stop(slot){
    if(!open)return;
    open=false;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    const tail=(head+pending++)%count;
    slots[tail]=slot;stamps[tail]=rows[slot+BEGIN];
  }
  return {start,stop,poll,invalidate,dispose};
}

function stats(values){
  const v=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!v.length)return null;
  const p=f=>v[Math.ceil(f*v.length)-1];
  return {n:v.length,p50:p(.50),p95:p(.95),p99:p(.99),max:v.at(-1)};
}

export function createFrameProbe(gl,now=()=>performance.now(),warmup=null){
  const rows=new Float32Array(2*HALF*STRIDE);
  const gpu=gpuTimer(gl,rows);
  let early=0,late=0,round=0,origin=0,current=null,slot=-1,lastRaf=NaN;
  let begin=0,raf=0,input=NaN,botMs=0,paths=0,pathMs=0,longest=0,links=0,linkMs=0;
  let inFrame=false,warmupPendingAtStart=null;
  const original=gl?.getProgramParameter;
  function programParameter(program,param){
    if(!inFrame||param!==gl.LINK_STATUS)return original.call(this,program,param);
    const t=now();
    try{return original.call(this,program,param);}
    finally{links++;linkMs+=now()-t;}
  }
  if(original)gl.getProgramParameter=programParameter;

  const watched=new WeakSet();
  function watchNavigation(nav){
    if(!nav||watched.has(nav))return nav;
    watched.add(nav);
    const path=nav.path;
    nav.path=function(ax,az,bx,bz,ay,by,gates){
      const start=now();
      try{return path.call(this,ax,az,bx,bz,ay,by,gates);}
      finally{
        const dt=now()-start;
        paths++;pathMs+=dt;longest=Math.max(longest,dt);
      }
    };
    return nav;
  }

  function beginFrame(time){
    begin=now();raf=time;inFrame=true;
    slot=-1;botMs=paths=pathMs=longest=links=linkMs=0;
    gpu?.poll();
  }
  // Determine the phase after simulation so a buy->live transition includes
  // the very first submitted live frame. Don't mix menu or paused time into it.
  function beginDraw(match,active){
    if(!active||match?.phase!=='live'){
      lastRaf=input=NaN;
      return;
    }
    if(current!==match||round!==match.round){
      gpu?.invalidate();
      warmupPendingAtStart=warmup?.pending??null;
      current=match;round=match.round;early=late=0;origin=begin;lastRaf=NaN;
    }
    // Pin the opening eight seconds independently of the rolling steady window.
    const index=begin-origin<EARLY_MS?early++%HALF:HALF+late++%HALF;
    slot=index*STRIDE;
    rows[slot+RAF]=raf-origin;
    rows[slot+BEGIN]=begin-origin;
    rows[slot+INTERVAL]=raf-lastRaf;
    lastRaf=raf;
    rows[slot+GPU]=NaN;
    rows[slot+INPUT]=input-origin;
    input=NaN;
    gpu?.start();
    rows[slot+DRAW]=now()-origin;
  }
  function endDraw(){
    if(slot<0)return;
    rows[slot+SUBMIT]=now()-origin;
    gpu?.stop(slot);
  }
  function endFrame(calls){
    inFrame=false;
    if(slot<0)return;
    rows[slot+CALLS]=calls;
    rows[slot+BOT]=botMs;
    rows[slot+PATHS]=paths;
    rows[slot+PATH_MS]=pathMs;
    rows[slot+LONGEST]=longest;
    rows[slot+LINKS]=links;
    rows[slot+LINK_MS]=linkMs;
    rows[slot+END]=now()-origin;
    slot=-1;
  }
  function summary(base,seen,raw){
    const n=Math.min(seen,HALF),out={seen,retained:n,overwritten:seen-n};
    const ids=Array.from({length:n},(_,i)=>(base+(seen-n+i)%HALF)*STRIDE);
    const values=(a,b)=>ids.map(k=>b===undefined?rows[k+a]:rows[k+a]-rows[k+b]);
    for(const field of [INTERVAL,BOT,PATHS,PATH_MS,LONGEST,CALLS,GPU,LINKS,LINK_MS]){
      out[columns[field]]=!original&&(field===LINKS||field===LINK_MS)?null:stats(values(field));
    }
    out.beforeDrawMs=stats(values(DRAW,BEGIN));
    out.renderMs=stats(values(SUBMIT,DRAW));
    out.toSubmitMs=stats(values(SUBMIT,BEGIN));
    out.callbackMs=stats(values(END,BEGIN));
    out.inputToSubmitMs=stats(values(SUBMIT,INPUT));
    out.linkCount=original?values(LINKS).reduce((a,b)=>a+b,0):null;
    out.linkTotalMs=original?values(LINK_MS).reduce((a,b)=>a+b,0):null;
    out.botOver6=values(BOT).filter(ms=>ms>6).length;
    if(raw)out.rows=ids.map(k=>columns.map((_,i)=>{
      const v=rows[k+i];
      return Number.isFinite(v)?(i<=END||i===INPUT?origin+v:v):null;
    }));
    return out;
  }
  function read({raw=false}={}){
    return {round,warmupPendingAtStart,warmup:warmup?.state??null,gpuSupported:!!gpu,linkTracking:!!original,columns:raw?columns.slice():undefined,
      first8s:summary(0,early,raw),after8s:summary(HALF,late,raw)};
  }
  function dispose(){
    if(gl?.getProgramParameter===programParameter)gl.getProgramParameter=original;
    gpu?.dispose();
  }
  return {beginFrame,beginDraw,endDraw,endFrame,watchNavigation,read,dispose,
    input(time){input=time;},botStep(ms){botMs+=ms;}};
}
