'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const Module=require('node:module');

async function exercise(create,T){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),anchors=new T.Group();
  const hidden=new T.Group(),pooled=new T.Mesh(),outside=new T.Mesh();
  const dark=new T.DirectionalLight(),lit=new T.HemisphereLight();
  const anchor=new T.Line(),errors=[],calls=[];
  hidden.visible=false;
  pooled.visible=false;
  pooled.frustumCulled=false;
  outside.position.set(250,20,50);
  dark.visible=false;
  lit.frustumCulled=false;
  hidden.add(pooled);
  anchors.add(anchor);
  scene.add(hidden,outside,camera,dark,lit);
  let disposed=false;
  anchor.material.addEventListener('dispose',()=>{disposed=true;});
  const objects=[scene,camera,hidden,pooled,outside,dark,lit,anchors,anchor];
  const flags=()=>objects.map(o=>[o.visible,o.frustumCulled]);
  const original=flags();
  function restored(){
    assert.deepEqual(flags(),original);
    assert.equal(anchors.parent,null);
    assert.equal(disposed,false);
  }
  let resolve,mode='pending';
  const failure=new Error('compiler failure');
  const renderer={compileAsync(root,cam){
    const included=[];
    root.traverseVisible(o=>{if(!o.frustumCulled)included.push(o);});
    calls.push({root,cam,included,atCompile:flags()});
    if(mode==='throw')throw failure;
    if(mode==='reject')return Promise.reject(failure);
    if(mode==='pending')return new Promise(r=>{resolve=r;});
    return Promise.resolve();
  }};
  const warm=create({renderer,scene,camera,anchors,onError:e=>errors.push(e)});
  const first=warm.request('arena');
  assert.equal(warm.request('round'),first);
  assert.equal(calls.length,0,'must not compile in the requesting render stack');
  assert.equal(warm.pending,true);
  await Promise.resolve();
  assert.equal(calls.length,1);
  restored(); // The compiler promise has deliberately not settled yet.
  const {root,cam,included,atCompile}=calls[0];
  assert.equal(root,scene);assert.equal(cam,camera);
  for(const o of [pooled,outside,anchor])assert.ok(included.includes(o));
  assert.deepEqual(atCompile.slice(5,7),original.slice(5,7),'do not modify either light');
  assert.equal(warm.request('weapon'),first);
  assert.equal(warm.request('materials'),first);
  assert.equal(warm.state.dirty,true);
  assert.equal(calls.length,1);
  mode='complete';
  resolve();await first;
  assert.equal(calls.length,2,'all in-flight requests share one follow-up');
  assert.equal(warm.state.completed,2);
  assert.equal(warm.pending,false);
  assert.equal(warm.state.dirty,false);
  restored();
  for(mode of ['throw','reject']){
    await warm.request('test');
    restored();
    assert.equal(warm.state.running,false);
  }
  assert.deepEqual(errors,[failure,failure]);
  mode='pending';
  const last=warm.request('last');
  await Promise.resolve();
  warm.request('queued');warm.dispose();resolve();
  await last;
  await warm.request('after dispose');
  assert.equal(calls.length,5);
  assert.equal(warm.state.completed,2);
  assert.equal(warm.pending,false);
  restored();
}

async function probeCoverage(){
  const {createFrameProbe}=await import('./public/frame-probe.js');
  const warmup={pending:true,get state(){return {running:this.pending};}};
  const probe=createFrameProbe(null,()=>20,warmup);
  const match={round:1,phase:'buy'};
  function draw(){
    probe.beginFrame(10);
    probe.beginDraw(match,true);
    probe.endDraw();probe.endFrame(1);
  }
  draw();assert.equal(probe.read().warmupPendingAtStart,null);
  match.phase='live';draw();
  warmup.pending=false;draw();
  assert.equal(probe.read().warmupPendingAtStart,true);
  assert.equal(probe.read().warmup.running,false);
  match.round++;draw();
  assert.equal(probe.read().warmupPendingAtStart,false);
}

async function gameCoverage(){
  // Run the real game entry with the same inert renderer/audio as the existing
  // gameplay tests. Only the renderer's compile methods are instrumented.
  const fixture=readFileSync(join(__dirname,'tests-nope-decoy-game.cjs'),'utf8');
  const cut=fixture.indexOf('  const local = harness();');
  assert.ok(cut>0);
  const code=fixture.slice(0,cut).replace('class Renderer {',`class Renderer {
    get isWebGPURenderer(){return module.modern;}
    compile(group){module.legacy.push(group);}
    compileAsync(scene){
      const rows=[];
      scene.traverseVisible(o=>{if(!o.frustumCulled)rows.push(o);});
      module.calls.push(rows);
      return Promise.resolve();
    }`);
  const file=join(__dirname,'warmup-fixture.cjs');
  const mod=new Module(file,module);
  mod.filename=file;mod.paths=module.paths;
  mod._compile(code+'\n return harness;\n}\nmodule.exports=main;',file);
  const harness=await mod.exports();
  mod.calls=[];mod.legacy=[];
  mod.modern=false;
  const old=harness();
  old.reset();
  assert.ok(mod.legacy.includes(old.run('effectProgramAnchors')));
  assert.ok(mod.legacy.includes(old.run('scene')));
  assert.equal(mod.calls.length,0);
  mod.modern=true;
  const game=harness();
  game.reset();
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  await flush();
  assert.equal(mod.calls.length,1);
  const objs=mod.calls[0];
  const find=name=>objs.find(o=>o.name===name);
  assert.equal(objs.filter(o=>o.name.startsWith('Viewmodel / ')).length,11);
  assert.ok(find('NOPE bottle / label'));
  assert.ok(find('NOPE face / shared decoy expression'));
  assert.ok(find('Ground weapon / vandal'));
  const line=find('Pickup / floor outline');
  assert.ok(line?.isLine&&!line.isLineLoop);
  const points=line.geometry.getAttribute('position');
  assert.equal(points.count,49);
  for(const f of ['getX','getY','getZ'])assert.equal(points[f](0),points[f](48));
  const anchors=game.run('effectProgramAnchors');
  const smoke=anchors.children.filter(o=>o.isMesh&&o.material.map===game.run('smokeTexture'));
  assert.equal(smoke.length,2);
  assert.deepEqual(smoke.map(o=>o.material.transparent).sort(),[false,true]);
  assert.equal(anchors.parent,null);
  game.run("match.phase='buy';addDrop({weapon:'ghost',x:0,z:0});addDrop({weapon:'ghost',x:0,z:1})");
  await flush();
  assert.equal(mod.calls.length,2);
  assert.ok(mod.calls[1].some(o=>o.name==='Ground weapon / ghost'));
  game.run("addDrop({weapon:'ghost',x:0,z:1});match.phase='live';addDrop({weapon:'pump',x:0,z:0})");
  await flush();assert.equal(mod.calls.length,2);
  game.run('map.lightingStudy={promise:Promise.resolve(true)};trackArenaMaterials(map)');
  await flush();assert.equal(mod.calls.length,3);
  game.run('trackArenaMaterials({lightingStudy:{promise:Promise.resolve(true)}})');
  await flush();assert.equal(mod.calls.length,3,'ignore async completions for old arenas');
  assert.equal(anchors.parent,null);
}

async function main(){
  const T=await import('./public/vendor/three.module.js');
  if(process.argv.includes('--negative')){
    const src=readFileSync(join(__dirname,'public/shader-warmup.js'),'utf8');
    for(const [name,before,after] of [
      ['hidden pools','object.visible=true','object.visible=object.visible'],
      ['off-camera meshes','object.frustumCulled=false','object.frustumCulled=true'],
      ['missing anchors','scene.add(anchors);',''],
      ['light changes','if(object.isLight)return;',''],
      ['stale visibility','saved[i].visible=saved[i+1];',''],
      ['retained anchors','anchors.removeFromParent();',''],
      ['dropped recompile','while(dirty&&!disposed)','if(dirty&&!disposed)'],
      ['render reentry','Promise.resolve().then(run)','run()']
    ]){
      assert.ok(src.includes(before));
      const variant=await import('data:text/javascript;base64,'+Buffer.from(src.replace(before,after)).toString('base64'));
      await assert.rejects(()=>exercise(variant.createShaderWarmup,T),{name:'AssertionError'});
      console.log('PASS detects '+name);
    }
    return;
  }
  const {createShaderWarmup}=await import('./public/shader-warmup.js');
  await exercise(createShaderWarmup,T);
  console.log('PASS synchronous collection, restore, retries, errors and cancellation');
  await probeCoverage();
  console.log('PASS live start never waits and records incomplete warmup per round');
  await gameCoverage();
  console.log('PASS classic, TSL, hidden weapons, pickups, effects and delayed materials');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
