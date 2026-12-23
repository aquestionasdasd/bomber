// Packed, unquantized template attributes. Originals remain available for an
// old server, a missing cache, and tools which build the source geometries.
export const avatarShapes=['renko','ono','iagnu','star-mascot','sunflower'];
const assets=new Map();
function unpack(id,raw){
 const length=new DataView(raw).getUint32(0,true),start=4+Math.ceil(length/4)*4;
 const [version,name,parts]=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,length)));
 if(version!==1||name!==id||!parts.length)throw Error('Invalid avatar data');
 let offset=start;
 for(const part of parts){
  let vertices=0;
  if(!part.frame||!part.material)throw Error('Invalid avatar template');
  for(const list of [part.attrs,part.morph]){
   for(const [key,n,dim] of list){
    if(!['position','normal','color','uv'].includes(key)||dim!==(key==='uv'?2:3)||
      !Number.isSafeInteger(n)||n<=0||n%(3*dim)!==0||(vertices&&vertices!==n/dim))throw Error('Invalid avatar array');
    vertices=n/dim;
    offset+=4*n;
   }
  }
  if(!['position','normal','uv'].every(key=>part.attrs.some(a=>a[0]===key)))throw Error('Missing avatar attributes');
 }
 if(offset!==raw.byteLength)throw Error('Invalid avatar geometry length');
 return {raw,parts,start};
}
export async function loadAvatarGeometry(){
 if(typeof DecompressionStream==='undefined')return;
 await Promise.all(avatarShapes.map(async id=>{
  try{
   const r=await fetch(new URL('./avatars/'+id+'.v1.bin',import.meta.url));
   if(!r.ok)return;
   const raw=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   assets.set(id,unpack(id,raw));
  }catch{ /* The procedural model is the fallback. */ }
 }));
}

export function readAvatarGeometry(T,id,geometries,templates){
 const cached=assets.get(id);
 if(!cached)return false;
 const {raw,parts}=cached;
 let cursor=cached.start;
 function attribute(size,dim){
  const a=new T.Float32BufferAttribute(new Float32Array(raw,cursor,size),dim);
  cursor+=4*size;return a;
 }
 for(const {frame,material,label,attrs,morph} of parts){
  const geometry=new T.BufferGeometry();
  for(const [key,n,dim] of attrs)geometry.setAttribute(key,attribute(n,dim));
  for(const [key,n,dim] of morph)(geometry.morphAttributes[key]??=[]).push(attribute(n,dim));
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometries.add(geometry);
  templates.push({frame,material,label,geometry});
 }
 return true;
}
