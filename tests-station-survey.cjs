const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{const load=f=>import(pathToFileURL(path.join(__dirname,'public',f)).href),T=await load('vendor/three.module.js');global.document={createElement:()=>({getContext:()=>new Proxy({measureText:t=>({width:t.length*8})},{get:(o,k)=>o[k]||(()=>{})})})};const{createMap}=await load('map.js');const h=createMap(T,new T.Group(),'hashimoto'),k=createMap(T,new T.Group(),'hirakata');
 assert.equal(h.surveyDetails.length,6);assert.equal(k.layout.version,7);
 for(const id of ['South_pedestrian_deck','Station_upper_Roof']){
  const art=k.world.getObjectByName(id+' / wayfinding');
  assert.ok(art?.isMesh&&art.parent.name===id);
  assert.equal(new T.Raycaster().intersectObject(art).length,0,'enamel bands cannot change bullet hits');
 }
 assert.equal(h.bounds.maxX-h.bounds.minX,164);assert.equal(k.combatBounds.maxX-k.combatBounds.minX,196);
 const g=h.world.getObjectByName('Station survey / facade details');assert.ok(g?.userData.stationSurvey);let draws=0,instances=0;
 g.traverse(o=>{if(o.isMesh){draws++;instances+=o.isInstancedMesh?o.count:1;assert.equal(o.userData.solid,false);const ray=new T.Raycaster(new T.Vector3(-20,1.7,-30),new T.Vector3(0,0,-1));assert.equal(ray.intersectObject(o).length,0,'pure trim cannot change bullet hits');}});assert.ok(draws<=12);assert.ok(instances<150);assert.ok(g.getObjectByName('Survey / JR JH28'));assert.ok(g.getObjectByName('Survey / Keio transfer'));assert.ok(g.getObjectByName('Survey / north deck'));
 assert.ok(h.world.getObjectByName('Survey / Mewe two-color wordmark'));assert.equal(h.colliders.length,196);assert.equal(h.ramps.length,2);assert.equal(k.ramps.length,12);console.log(JSON.stringify({groups:3,surveyDraws:draws,surveyInstances:instances,hashimotoCollision:h.colliders.length,hirakataCollision:k.colliders.length}));
})().catch(e=>{console.error(e);process.exitCode=1;});
