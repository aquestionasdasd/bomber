import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import * as T from '../public/vendor/three.module.js';
import {avatarShapes,loadAvatarGeometry,readAvatarGeometry} from '../public/avatar-preparation.js';
const dir=new URL('../public/avatars/',import.meta.url);
const check=process.argv.includes('--check');
if(!check)mkdirSync(dir,{recursive:true});
const held=new Map();
for(const id of avatarShapes){
 const {acquireAssets}=await import('../public/'+id+'-avatar.js');
 const lease=acquireAssets(T);
 held.set(id,lease);
 const buffers=[];
 function record(key,a){
  assert.ok(a.array instanceof Float32Array&&!a.normalized&&!a.isInterleavedBufferAttribute);
  buffers.push(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength));
  return [key,a.array.length,a.itemSize];
 }
 const parts=lease.cache.templates.map(({frame,material,label,geometry:g})=>{
  assert.ok(!g.index&&!g.morphTargetsRelative&&!g.groups.length&&!g.name&&!Object.keys(g.userData).length);
  const attrs=Object.entries(g.attributes).map(([k,v])=>record(k,v));
  const morph=Object.entries(g.morphAttributes).flatMap(([k,a])=>a.map(v=>record(k,v)));
  return {frame,material,label,attrs,morph};
 });
 const info=Buffer.from(JSON.stringify([1,id,parts])),header=Buffer.alloc(4+4*Math.ceil(info.length/4));
 header.writeUInt32LE(info.length);info.copy(header,4);
 const raw=Buffer.concat([header,...buffers]),path=new URL(id+'.v1.bin',dir);
 if(!check)writeFileSync(path,gzipSync(raw,{level:7}));
 const bytes=readFileSync(path);
 assert.ok(gunzipSync(bytes).equals(raw),id+' stale geometry');
 console.log(id,parts.length,'templates',bytes.length,'bytes');
}
// Exercise the same decompressor and loader the browser uses. Compare the
// actual decoded data, including the exact order of all morph target buffers.
globalThis.fetch=async()=>new Response(new Uint8Array([1,2,3]));
await loadAvatarGeometry();
assert.equal(readAvatarGeometry(T,avatarShapes[0],new Set(),[]),false);
globalThis.fetch=async url=>new Response(Uint8Array.from(readFileSync(url)));
await loadAvatarGeometry();
for(const [id,{cache,release}] of held){
 const parts=[],geometries=new Set();
 assert.ok(readAvatarGeometry(T,id,geometries,parts),id);
 assert.equal(parts.length,cache.templates.length);
 for(const [i,a] of parts.entries()){
  const b=cache.templates[i],g=a.geometry,h=b.geometry;
  for(const k of ['frame','material','label'])assert.equal(a[k],b[k]);
  assert.deepEqual(g.boundingBox,h.boundingBox);assert.deepEqual(g.boundingSphere,h.boundingSphere);
  assert.deepEqual(Object.keys(g.attributes),Object.keys(h.attributes));
  for(const k in h.attributes)assert.deepEqual(g.attributes[k].array,h.attributes[k].array);
  assert.deepEqual(Object.keys(g.morphAttributes),Object.keys(h.morphAttributes));
  for(const k in h.morphAttributes){
   assert.equal(g.morphAttributes[k].length,h.morphAttributes[k].length);
   h.morphAttributes[k].forEach((a,j)=>assert.deepEqual(g.morphAttributes[k][j].array,a.array));
  }
 }
 for(const g of geometries)g.dispose();
 const finish=m=>[m.type,m.side,m.color?.getHex(),m.opacity,m.transparent,m.depthWrite,m.roughness,m.metalness,
  m.vertexColors,m.bumpScale,m.polygonOffset,m.polygonOffsetFactor,m.polygonOffsetUnits,m.emissive?.getHex(),m.emissiveIntensity,
  ...['map','alphaMap','bumpMap','roughnessMap','normalMap'].map(k=>m[k]?.name)];
 const surfaces=cache=>[...cache.materials].map(([name,m])=>[name,...finish(m)]);
 const before=surfaces(cache);
 release();
 const {acquireAssets}=await import('../public/'+id+'-avatar.js');
 const loaded=acquireAssets(T);
 assert.deepEqual(surfaces(loaded.cache),before,id+' materials changed with cached assets');
 assert.equal(loaded.cache.templates.length,parts.length);
 loaded.release();
}
console.log('PASS original and baked avatar arrays, deformations and bounds');
