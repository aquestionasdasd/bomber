// Run with Node after editing a procedural face or cloth pattern.
import {writeFileSync,readFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {deepEqual} from 'node:assert/strict';
import * as T from '../public/vendor/three.module.js';
import {createAgentModel} from '../public/agent-model.js';

const path=new URL('../public/avatar-surfaces.bin',import.meta.url);
const surfaces=new Map(),parts=[];
for(const character of ['renko','mend','frost']){
  const model=createAgentModel(T,{character});
  model.group.traverse(mesh=>{
    for(const tex of Object.values(mesh.material||{})){
      if(tex?.isDataTexture&&/^(Renko|Sunflower|Ono) surface \/ /.test(tex.name))
        surfaces.set(tex.name,tex.image);
    }
  });
  model.dispose();
}
for(const [name,{width,height,data}] of surfaces){
  if(width!==height||data.length!==width*height*4)throw Error(name);
  const key=Buffer.from(name),header=Buffer.alloc(4);
  header.writeUInt16LE(key.length);header.writeUInt16LE(width,2);
  parts.push(header,key,data);
}
const bytes=Buffer.concat(parts);
if(process.argv.includes('--check'))deepEqual(gunzipSync(readFileSync(path)),bytes);
else writeFileSync(path,gzipSync(bytes,{level:9}));
console.log(surfaces.size,'avatar surfaces,',bytes.length,'bytes before compression');
