// r187's initialized forward drawing pipeline projects the scene synchronously
// in compileAsync, then compiles the collected items across multiple tasks.
// Never keep the temporary visibility changes across an await or a render.
export function createShaderWarmup({renderer,scene,camera,anchors,bots,onError=console.warn}){
  let running=null,dirty=false,disposed=false,token=0,completed=0,failures=0;
  let reason='',lastSyncMs=0,lastTotalMs=0;
  const saved=[];
  let full=false;
  function collect(){
    // Once a full scene is ready, only the newly attached roster needs
    // projection. A queued scene change must always win over a round request.
    const root=bots&&completed&&!failures&&!full?bots:scene;
    full=false;
    try{
      if(root===scene)scene.add(anchors);
      root.traverse(object=>{
        if(object.isLight)return;
        if(object.visible&&!object.frustumCulled)return;
        saved.push(object,object.visible,object.frustumCulled);
        object.visible=true;
        object.frustumCulled=false;
      });
      return root===scene?renderer.compileAsync(scene,camera):renderer.compileAsync(root,camera,scene);
    }finally{
      for(let i=0;i<saved.length;i+=3){
        saved[i].visible=saved[i+1];
        saved[i].frustumCulled=saved[i+2];
      }
      saved.length=0;
      anchors.removeFromParent();
    }
  }

  async function run(){
    try{
      while(dirty&&!disposed){
        dirty=false;
        const mine=++token,start=performance.now();
        try{
          const work=collect();
          lastSyncMs=performance.now()-start;
          await work;
          if(mine===token)completed++;
        }catch(error){
          if(mine===token){failures++;onError(error);}
        }finally{
          lastTotalMs=performance.now()-start;
        }
      }
    }finally{running=null;}
  }
  function request(why){
    if(disposed)return Promise.resolve();
    reason=why;
    if(why!=='round')full=true;
    dirty=true;
    // Even calls made by simulation, directly inside frame(), collect only
    // after the current call stack (including all render passes) has returned.
    return running??=Promise.resolve().then(run);
  }
  return {
    request,
    dispose(){disposed=true;dirty=false;token++;},
    get pending(){return !!running;},
    get state(){return {token,running:!!running,dirty,completed,failures,reason,lastSyncMs,lastTotalMs};}
  };
}
