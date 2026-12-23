// Each occluder is an actual opaque rectangular face from the baked mesh.
// Project both boxes to a common plane. The extrema of the linear-fractional
// intersections occur at corners when the denominator never changes sign.
export function behind(eye,box,wall){
 const [axis,plane,u0,u1,v0,v1]=wall;
 const front=box[axis]>plane+.05&&eye[axis+3]<plane-.12;
 if(!front&&!(box[axis+3]<plane-.05&&eye[axis]>plane+.12))return false;
 const u=(axis+1)%3,v=(axis+2)%3;
 for(let i=axis;i<=axis+3;i+=3)for(let j=axis;j<=axis+3;j+=3){
  const t=(plane-eye[i])/(box[j]-eye[i]),s=1-t;
  if(eye[u]*s+box[u]*t<=u0+.04||eye[u+3]*s+box[u+3]*t>=u1-.04||
     eye[v]*s+box[v]*t<=v0+.04||eye[v+3]*s+box[v+3]*t>=v1-.04)return false;
 }
 return true;
}
export function sector(x,y,z){
 return Math.floor(x/6)+','+Math.floor((y+.1)/2.1)+','+Math.floor(z/6);
}
export function sectorBox(key){
 const [x,y,z]=key.split(',').map(Number);
 return [x*6,y*2.1-.1,z*6,x*6+6,y*2.1+2,z*6+6];
}
export function stageKey(bytes){
 const data=new Uint32Array(bytes);
 let h=0;
 for(let i=0;i<data.length;i++)h=Math.imul(h,31)+data[i]|0;
 return [1,data.length,h].join('/');
}

// Never replace the raycast or destruction geometry. The main colour pass
// borrows a compact index; only a sector transition rewrites its contents.
export function createSectorView(T,meshes,raw,data){
 if(!data||data.batches!==meshes.length||data.key!==stageKey(raw))return;
 const batches=meshes.map(mesh=>({mesh,source:mesh.geometry,runs:[],active:null}));
 data.ranges.forEach(([batch,spans],id)=>{
  const b=batches[batch];
  for(let i=0;i<spans.length;i+=2)b.runs.push({id,start:spans[i],end:spans[i+1]});
 });
 for(const b of batches){
  b.runs.sort((a,b)=>a.start-b.start);
  b.source.addEventListener('dispose',()=>{b.view?.dispose();b.view=null;});
 }
 const mask=new Uint8Array(data.ranges.length);
 let previous=null;
 const stats={hiddenTriangles:0,transitions:0,indexBytes:0};
 function collect(b){
  const {source,runs}=b;
  let removed=0;
  for(const r of runs)if(mask[r.id])removed+=r.end-r.start;
  if(!removed){b.removed=0;b.active=source;return;}
  b.removed=removed/3;
  if(removed===source.index.count){b.active=null;return;}
  if(!b.view){
   b.view=new T.BufferGeometry();
   b.view.attributes=source.attributes;
   b.view.boundingSphere=source.boundingSphere;
   b.view.setIndex(new T.BufferAttribute(new source.index.array.constructor(source.index.count),1).setUsage(T.DynamicDrawUsage));
  }
  const original=source.index.array,index=b.view.index;
  let start=0,n=0;
  for(const r of runs)if(mask[r.id]){
   if(start<r.start){index.array.set(original.subarray(start,r.start),n);n+=r.start-start;}
   start=r.end;
  }
  index.array.set(original.subarray(start),n);
  b.view.setDrawRange(0,original.length-removed);
  stats.indexBytes+=index.array.byteLength;
  index.needsUpdate=true;
  b.active=b.view;
 }
 function begin(eye,hidden){
  const key=sector(eye.x,eye.y,eye.z);
  if(previous!==key){
   const old=mask.slice();
   mask.fill(0);
   for(const id of data.hidden[key]||[])mask[id]=1;
   if(previous===null)for(const b of batches)b.dirty=true;
   else for(let i=0;i<mask.length;i++)if(old[i]!==mask[i])batches[data.ranges[i][0]].dirty=true;
   stats.hiddenTriangles=0;stats.transitions++;
   for(const b of batches){
    if(b.dirty){collect(b);b.dirty=false;}
    stats.hiddenTriangles+=b.removed;
   }
   previous=key;
  }
  for(const b of batches)if(b.mesh.visible){
   if(!b.active){hidden.push(b.mesh);b.mesh.visible=false;}
   else b.mesh.geometry=b.active;
  }
 }
 function end(){for(const b of batches)b.mesh.geometry=b.source;}
 return {begin,end,stats};
}
