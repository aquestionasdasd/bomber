import fs from 'node:fs';
import * as T from '../public/vendor/three.module.js';
import {createMap} from '../public/map.js';
// Texture paint is irrelevant to an irradiance (albedo excluded) bake.
const ctx=new Proxy({measureText:()=>({width:80})},{get:(o,k)=>o[k]||(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const studio=process.argv.includes('--studio');
const map=createMap(T,new T.Scene(),studio?'womb-v2':'womb'),study=map.lightingStudy;
map.world.updateMatrixWorld(true);
const selected=new Set(study.groups.filter(g=>g.data).map(g=>g.mesh)),objects=[];
map.world.traverse(m=>{
 if(!m.isMesh||(!m.name.startsWith('WOMB / ')&&!m.userData.studio)||!m.visible||m.userData.trcDoor||m.geometry.attributes.position.count===0)return;
 const g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();g.applyMatrix4(m.matrixWorld);
 const color=m.material.color?.toArray()||[.5,.5,.5];
 objects.push({name:m.name,position:Array.from(g.attributes.position.array),uv:g.attributes.uv1?Array.from(g.attributes.uv1.array):null,selected:selected.has(m),color,emission:m.material.emissive?.toArray().map(v=>v*(m.material.emissiveIntensity||0))||[0,0,0]});g.dispose();
});
const data={stage:'womb',hash:study.hash,size:study.size,density:study.density,charts:study.charts,atlas:study.atlas,config:study.config,lights:study.lights,objects};
if(studio)data.stage='womb2';
fs.writeFileSync(process.argv[2]||'womb-bake-input.json',JSON.stringify(data));
console.log(JSON.stringify({hash:data.hash,size:data.size,density:data.density,charts:data.charts,objects:objects.length,lights:study.lights.length,triangles:objects.reduce((s,o)=>s+o.position.length/9,0)}));
