import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import { createFrameProbe } from './public/frame-probe.js';

// Reuse the game fixture so the test exercises the actual URL switch, callbacks
// and mouse observer with no network, audio, real canvas or browser dependencies.
async function verifyGame(){
  const base=readFileSync(new URL('./tests-nope-decoy-game.cjs',import.meta.url),'utf8');
  const end=base.indexOf('  const local = harness();');
  assert.ok(end>0);
  const fixture=base.slice(0,end).replace('const sandbox = { ...imported,',
    'const sandbox = { ...imported, location:{search:module.search}, URLSearchParams,');
  const path=fileURLToPath(new URL('./frame-probe-harness.cjs',import.meta.url));
  const mod=new Module(path);
  mod.filename=path;
  mod._compile(fixture+'\n return harness;\n}\nmodule.exports=main;',path);
  const harness=await mod.exports();
  let reference;
  for(const search of ['', '?frameProbe=0', '?frameProbe=1']){
    mod.search=search;
    const h=harness();
    h.reset();
    const enabled=search==='?frameProbe=1';
    const api=h.sandbox.window.hashimotoGame;
    assert.equal('probe' in api,enabled);
    h.run('locked=true;document.pointerLockElement=canvas;match.phase="live";resetMouseLook()');
    const pose=h.run(`
      for(let i=1;i<=80;i++)observeMouseLook({movementX:3,movementY:-2,timeStamp:i,target:canvas});
      JSON.stringify([player.yaw,player.pitch,camera.rotation.x,camera.rotation.y])
    `);
    assert.notEqual(JSON.parse(pose)[0],0);
    reference??=pose;
    assert.equal(pose,reference);
    h.run('frame(0)');
    if(enabled){
      assert.equal(Object.getOwnPropertyDescriptor(api,'probe').writable,false);
      const data=api.probe({raw:true});
      assert.equal(data.first8s.seen,1);
      // Relative timestamps are stored in Float32 before conversion back to absolute time.
      assert.ok(Math.abs(data.first8s.rows[0][data.columns.indexOf('inputTime')]-80)<.01);
      h.run('frame(0)');
      assert.equal(api.probe().first8s.inputToSubmitMs.n,1);
    }
  }
}

function run(create){
  let time=120000000,ready=false,disjoint=false,active=null,resultReads=0;
  const gl={
    LINK_STATUS:1,CURRENT_QUERY:2,QUERY_RESULT_AVAILABLE:3,QUERY_RESULT:4,
    getExtension:name=>name==='EXT_disjoint_timer_query_webgl2'?{TIME_ELAPSED_EXT:5,GPU_DISJOINT_EXT:6}:null,
    getParameter(p){assert.equal(p,6);return disjoint;},
    getQuery(){return active;},
    createQuery:()=>({}),deleteQuery(){},
    beginQuery(target,q){assert.equal(target,5);assert.equal(active,null);active=q;},
    endQuery(){assert.ok(active);active=null;},
    getQueryParameter(q,p){
      if(p===this.QUERY_RESULT_AVAILABLE)return ready;
      assert.ok(ready,'read of unavailable GPU query');
      assert.equal(p,this.QUERY_RESULT);resultReads++;return 2500000;
    },
    getProgramParameter(program,p){assert.equal(this,gl);time+=p===this.LINK_STATUS?7:1;return program;}
  };
  const original=gl.getProgramParameter,now=()=>time,match={phase:'buy',round:1};
  const probe=create(gl,now);
  const nav={path(a,b,c,d,e=0,f=0,g=false){assert.equal(this,nav);time+=a;return [a,b,c,d,e,f,g];}};
  probe.watchNavigation(nav);probe.watchNavigation(nav);
  function draw(active=true){
    probe.beginFrame(time-.5);probe.beginDraw(match,active);probe.endDraw();probe.endFrame(120);
  }
  draw();
  assert.equal(probe.read().first8s.seen,0);
  match.phase='live';
  const t=time;
  probe.input(t-2);probe.input(t-1);probe.beginFrame(t-.5);
  probe.botStep(3);probe.botStep(1);
  nav.path(1);
  assert.deepEqual(nav.path(3,2,1,4,5,6,true),[3,2,1,4,5,6,true]);
  probe.beginDraw(match,true);
  assert.equal(gl.getProgramParameter('ignore',0),'ignore');
  assert.equal(gl.getProgramParameter('link',1),'link');
  probe.endDraw();time++;probe.endFrame(41);
  const out=probe.read({raw:true}),a=out.first8s;
  assert.equal(a.seen,1);
  assert.equal(a.botMs.max,4);
  assert.equal(a.paths.max,2);
  assert.equal(a.pathMs.max,4);
  assert.equal(a.pathMaxMs.max,3);
  assert.equal(a.linkCount,1);assert.equal(a.linkTotalMs,7);
  assert.equal(a.inputToSubmitMs?.p50,13);
  assert.equal(a.renderMs.max,8);assert.equal(a.beforeDrawMs.max,4);
  assert.equal(a.callbackMs.p99,13);
  assert.equal(a.gpuMs,null);
  assert.equal(a.rows[0][out.columns.indexOf('raf')],t-.5);
  assert.equal(a.rows[0][out.columns.indexOf('inputTime')],t-1);
  a.rows[0][0]=1;out.columns.length=0;
  assert.equal(probe.read({raw:true}).first8s.rows[0][0],t-.5);
  time=t+7999;draw();
  assert.equal(resultReads,0);
  ready=true;time=t+8000;draw();
  const b=probe.read();
  assert.equal(b.first8s.seen,2);assert.equal(b.after8s.seen,1);
  assert.equal(b.first8s.inputToSubmitMs.n,1);
  assert.equal(b.first8s.gpuMs.max,2.5);
  assert.equal(b.after8s.gpuMs,null);
  assert.equal(b.first8s.linkCount,1);assert.equal(b.after8s.linkCount,0);
  disjoint=true;time++;draw();disjoint=false;
  assert.equal(probe.read().after8s.gpuMs,null);
  // Reject outstanding GPU results across rounds, even at the same relative time.
  ready=false;match.round++;time++;draw();
  assert.equal(probe.read().first8s.seen,1);assert.equal(probe.read().after8s.seen,0);
  ready=true;time++;draw(false);
  assert.equal(probe.read().first8s.gpuMs.n,1);
  probe.dispose();assert.equal(gl.getProgramParameter,original);
  const fallback=create(null,now);
  for(let i=0;i<2420;i++){
    time+=4;
    fallback.beginFrame(time);fallback.beginDraw(match,true);fallback.endDraw();fallback.endFrame(i);
  }
  const before=fallback.read();
  assert.equal(before.first8s.retained,2000);
  assert.equal(before.first8s.linkCount,null);
  assert.equal(before.first8s.gpuMs,null);
  for(let i=0;i<2300;i++){
    time+=4;fallback.beginFrame(time);fallback.beginDraw(match,true);fallback.endDraw();fallback.endFrame(2420+i);
  }
  const final=fallback.read({raw:true});
  assert.equal(final.first8s.drawCalls.max,1999);
  assert.equal(final.after8s.retained,2048);
  assert.equal(final.after8s.overwritten,672);
  assert.equal(final.after8s.rows[0][final.columns.indexOf('drawCalls')],2672);
  assert.equal(final.after8s.drawCalls.max,4719);
}

if(process.argv.includes('--negative')){
  const source=readFileSync(new URL('./public/frame-probe.js',import.meta.url),'utf8');
  for(const [name,from,to] of [
    ['double-counted paths','paths++;','paths+=2;'],
    ['late cutoff','begin-origin<EARLY_MS','begin-origin<=EARLY_MS'],
    ['wrong GL filter','param!==gl.LINK_STATUS','false'],
    ['lost GPU disjoint','if(gl.getParameter(ext.GPU_DISJOINT_EXT))invalidate();',''],
    ['stale input','rows[slot+INPUT]=input-origin;','rows[slot+INPUT]=NaN;']
  ]){
    assert.ok(source.includes(from));
    const mutated=await import('data:text/javascript;base64,'+Buffer.from(source.replace(from,to)).toString('base64'));
    assert.throws(()=>run(mutated.createFrameProbe),{name:'AssertionError'});
    console.log('PASS detects '+name);
  }
}else{
  run(createFrameProbe);
  await verifyGame();
  console.log('PASS opt-in only, read-only game API and unchanged view angles');
  console.log('PASS frame timing, navigation, input, link filtering, async GPU, round changes and ring wrap');
}
