// Sample one GPU fence every twelve draws. A zero-timeout poll must never
// wait for the driver. No gl.finish(), readbacks, or skipped input frames.
export function watchQueue(gl,now=()=>performance.now()){
 if(!gl?.fenceSync||!gl?.clientWaitSync)return null;
 let fence,frames=0,age=0,start=0,delayed=false;
 function release(){
  if(fence)gl.deleteSync(fence);
  fence=null;age=frames=0;
 }
 return {
  submitted(){
   if(!fence&&++frames>=12){
    frames=age=0;
    fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(fence)start=now();
    else delayed=false;
   }
  },
  delayed(){
   // The resolution controller samples every frame. Hold a completed
   // observation until the next one. A single slow tick is not a backlog.
   if(!fence)return delayed;
   const state=gl.clientWaitSync(fence,0,0);
   if(state!==gl.TIMEOUT_EXPIRED){release();delayed=false;return false;}
   if(++age>=2&&now()-start>22){
    delayed=true;
    release();
   }else if(age>=12){release();delayed=false;}
   return delayed;
  },
  reset(){release();delayed=false;}
 };
}

// Cache only the small, static map layer. Buses, players and site markers
// are drawn from the latest state. One entry per floor in the current arena.
export function createMapLayer(){
 const floors=new Map();
 let owner,revision,collapsed;
 return function paint(map,key,w,h,floor,ctx,draw){
  if(!map.rebuilt||typeof ctx.drawImage!=='function')return draw(ctx);
  const rev=map.collision.revision,down=!!map.world.userData.bomberCollapsed;
  if(owner!==map||revision!==rev||collapsed!==down){
   owner=map;revision=rev;collapsed=down;floors.clear();
  }
  let entry=floors.get(floor);
  if(!entry||entry.key!==key){
   const canvas=document.createElement('canvas');
   canvas.width=w;canvas.height=h;
   const context=canvas.getContext('2d');
   if(!context)return draw(ctx);
   draw(context);
   entry={canvas,key};floors.set(floor,entry);
  }
  ctx.drawImage(entry.canvas,0,0);
 };
}
