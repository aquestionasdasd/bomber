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
// A connected ornament belongs to one cell, including across export tiles.
// Distances use the nearest possible points of both boxes. A two-metre
// hysteresis band prevents flicker when walking along a threshold.
function detailZones(lod){
 return (lod?.zones||[]).map(([tier,x,y,z])=>({
  x:x*6+3,y:y*6+3,z:z*6+3,range:[0,12,30,60][tier],far:false,batches:new Set()
 }));
}
function updateDetail(zones,box,enabled){
 for(const zone of zones){
  const dx=Math.max(0,zone.x-3.25-box[3],box[0]-zone.x-3.25);
  const dy=Math.max(0,zone.y-3.25-box[4],box[1]-zone.y-3.25);
  const dz=Math.max(0,zone.z-3.25-box[5],box[2]-zone.z-3.25);
  const far=enabled&&dx*dx+dy*dy+dz*dz>(zone.range+(zone.far?0:2))**2;
  if(far!==zone.far){
   zone.far=far;
   for(const b of zone.batches)b.dirty=true;
  }
 }
}
function splitDetails(b,parts,lod,zones){
 const tagged=[];
 let offset=0;
 for(const part of parts){
  const list=lod.parts[part.offset]||[];
  for(let i=0;i<list.length;i+=3){
   const zone=zones[list[i+2]];
   zone.batches.add(b);
   tagged.push({start:offset+list[i],end:offset+list[i+1],zone});
  }
  offset+=part.len;
 }
 if(!tagged.length)return;
 const runs=[];
 let i=0;
 for(const {start,end,id} of b.runs){
  let pos=start;
  while(i<tagged.length&&tagged[i].start<end){
   const tag=tagged[i];
   if(pos<tag.start)runs.push({start:pos,end:tag.start,id});
   runs.push({start:Math.max(pos,tag.start),end:Math.min(end,tag.end),id,zone:tag.zone});
   pos=tag.end;
   if(pos>end)break;
   i++;
  }
  if(pos<end)runs.push({start:pos,end,id});
 }
 b.runs=runs;
}
// A station can have 41 independently breakable objects. Unbroken objects
// in one small area share a draw. One missing or occluded object switches the
// entire group back to its own indices for that frame.
function groupTargets(T,batches,layout){
 const groups=new Map(),out=[];
 for(const [j,b] of batches.entries()){
  if(!layout?.[j]?.target)continue;
  const p=b.source.boundingSphere.center;
  const key=Math.floor(p.x/32)+','+Math.floor(p.z/32);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(b);
 }
 for(const list of groups.values()){
  if(list.length<2)continue;
  const geometry=new T.BufferGeometry();
  for(const name of ['position','normal','color']){
   const attr=list[0].source.attributes[name];
   const values=new attr.array.constructor(list.reduce((n,b)=>n+b.source.attributes[name].array.length,0));
   let offset=0;
   for(const b of list){
    const data=b.source.attributes[name].array;
    values.set(data,offset);offset+=data.length;
   }
   geometry.setAttribute(name,new T.BufferAttribute(values,3,attr.normalized));
  }
  const indices=[];
  let start=0;
  for(const b of list){
   for(const index of b.source.index.array)indices.push(start+index);
   start+=b.source.attributes.position.count;
  }
  geometry.setIndex(indices);geometry.computeBoundingSphere();
  list[0].source.addEventListener('dispose',()=>geometry.dispose());
  out.push({list,geometry});
 }
 return out;
}
export function createSectorView(T,meshes,raw,data,lod,layout){
 if(!data||data.batches!==meshes.length||data.key!==stageKey(raw))return;
 if(lod?.key!==data.key)lod=null;
 const zones=detailZones(lod);
 const batches=meshes.map(mesh=>({mesh,source:mesh.geometry,runs:[],active:null}));
 data.ranges.forEach(([batch,spans],id)=>{
  const b=batches[batch];
  for(let i=0;i<spans.length;i+=2)b.runs.push({id,start:spans[i],end:spans[i+1]});
 });
 for(const [j,b] of batches.entries()){
  b.runs.sort((a,b)=>a.start-b.start);
  let next=0;
  for(const r of b.runs){
   if(r.start!==next||r.end<=r.start||r.end%3!==0)return;
   next=r.end;
  }
  if(next!==b.source.index.count)return;
  if(lod)splitDetails(b,layout[j].parts,lod,zones);
  b.source.addEventListener('dispose',()=>{b.view?.dispose();b.view=null;});
 }
 const targetGroups=groupTargets(T,batches,layout);
 const mask=new Uint8Array(data.ranges.length);
 let previous=null,allowDetails=null;
 const stats={hiddenTriangles:0,lodTriangles:0,transitions:0,indexBytes:0};
 function collect(b){
  const {source,runs}=b;
  let removed=0;
  b.detail=0;
  for(const r of runs)if(mask[r.id]||r.zone?.far){
   removed+=r.end-r.start;
   if(!mask[r.id])b.detail+=(r.end-r.start)/3;
  }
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
  for(const r of runs)if(mask[r.id]||r.zone?.far){
   if(start<r.start){index.array.set(original.subarray(start,r.start),n);n+=r.start-start;}
   start=r.end;
  }
  index.array.set(original.subarray(start),n);
  b.view.setDrawRange(0,original.length-removed);
  stats.indexBytes+=index.array.byteLength;
  index.needsUpdate=true;
  b.active=b.view;
 }
 function begin(eye,hidden,allow=true){
  const key=sector(eye.x,eye.y,eye.z);
  if(previous!==key||allowDetails!==allow){
   allowDetails=allow;
   const old=mask.slice();
   mask.fill(0);
   for(const id of data.hidden[key]||[])mask[id]=1;
   if(previous===null)for(const b of batches)b.dirty=true;
   else for(let i=0;i<mask.length;i++)if(old[i]!==mask[i])batches[data.ranges[i][0]].dirty=true;
   if(zones.length)updateDetail(zones,sectorBox(key),allow);
   stats.hiddenTriangles=stats.lodTriangles=0;stats.transitions++;
   for(const b of batches){
    if(b.dirty){collect(b);b.dirty=false;}
    stats.hiddenTriangles+=b.removed-b.detail;stats.lodTriangles+=b.detail;
   }
   previous=key;
  }
  for(const b of batches)if(b.mesh.visible){
   if(!b.active){hidden.push(b.mesh);b.mesh.visible=false;}
   else b.mesh.geometry=b.active;
  }
  for(const {list,geometry} of targetGroups){
   const first=list[0].mesh;
   if(!list.every(b=>b.mesh.visible&&b.active===b.source&&!b.mesh.matrixAutoUpdate&&
      b.mesh.parent===first.parent&&b.mesh.material===first.material&&b.mesh.matrix.equals(first.matrix)))continue;
   list[0].mesh.geometry=geometry;
   for(let i=1;i<list.length;i++){
    const mesh=list[i].mesh;
    mesh.visible=false;hidden.push(mesh);
   }
  }
 }
 function end(){for(const b of batches)b.mesh.geometry=b.source;}
 return {begin,end,stats};
}
