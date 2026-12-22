// Only the immutable pixels are shared. Each rig keeps its existing texture
// sampler, colour space, GPU lifetime and procedural fallback.
let surfaces=new Map();
export function avatarPixels(name,size,paint){
  const bytes=surfaces.get(name);
  if(bytes?.length===size*size*4)return bytes;
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)paint(data,(y*size+x)*4,x,y,size);
  return data;
}

export function installAvatarSurfaces(buffer){
  const view=new DataView(buffer),next=new Map(),decoder=new TextDecoder();
  let i=0;
  while(i<buffer.byteLength){
    const n=view.getUint16(i,true),size=view.getUint16(i+2,true);i+=4;
    const key=decoder.decode(new Uint8Array(buffer,i,n));i+=n;
    const length=size*size*4;
    if(!n||!size||next.has(key))throw Error('Invalid avatar surface');
    next.set(key,new Uint8Array(buffer,i,length));i+=length;
  }
  surfaces=next;
}

export async function loadAvatarSurfaces(){
  if(typeof DecompressionStream==='undefined')return;
  try{
    const r=await fetch(new URL('./avatar-surfaces.bin',import.meta.url));
    if(!r.ok)return;
    const data=await r.arrayBuffer();
    installAvatarSurfaces(new Uint8Array(data)[0]===31?
      await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():data);
  }catch{
    // Missing, stale or incomplete optional bake: paint from source instead.
  }
}
