import {createSectorView} from './visibility-grid.js';
import womb from './architecture/womb.js';
import trc from './architecture/trc.js';
import hashimoto from './architecture/hashimoto.js';
import hirakata from './architecture/hirakata.js';
import {createCollisionIndex} from './collision.js';
import {walkSurface} from './walk-surface.js';
import {decodeRoutes} from './route-data.js';
import {createTrcTraversal} from './trc-traversal.js';
import {createBusModels,createTrafficClock,ovalRoute} from './bus-traffic.js';
import {createBusDestruction} from './bus-destruction.js';
import {graphics} from './graphics.js';

const plans={womb,trc,hashimoto,hirakata};
const names={womb:'WOMB / 音の螺旋',trc:'TRC / 音の市',hashimoto:'橋本駅 / 北口デッキ',hirakata:'枚方市駅 / 南口歩道橋'};
const hints={
 womb:'1Fバーの左右で西階段と東階段へ。2FはAメイン、3Fは音響卓、4FはBサブ。転送ゲートは1F→3Fと4F→2F。',
 trc:'屋外から西展示棟・総合受付・東搬入口に分岐。西のダクトからAのギャラリーへ、東の地下トンネルからBの背後へ。Fでシャッターとはしごを操作。',
 hashimoto:'JR北口から西のバス乗り場Aと、東のミウィ前Bへ。中央階段からはロータリーを囲むデッキへ上がれます。',
 hirakata:'T-SITE前から南口歩道橋を渡ると中央改札。地上の西側はバス通りA、東改札を抜けると2階の枚方モール前Bです。バスを運転して地上の遮蔽物を破壊できます。'
};
const pos=([x,z,y=0])=>({x,z,y});
const rect=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d]];
const layers=new Map(),routes=new Map(),visibility=new Map(),detail=new Map();
export function supplyArchitecture(id,bytes){layers.set(id,bytes);}
async function loadBake(id,kind,signal){
 try{
  const r=await fetch(new URL('./architecture/'+id+'.'+kind+'.bin',import.meta.url),{signal});
  if(!r.ok)return;
  const data=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if(!signal.aborted){
   if(kind==='routes')routes.set(id,decodeRoutes(data,plans[id]));
   else if(kind==='lod')detail.set(id,data);
   else visibility.set(id,data);
  }
 }catch{ /* A cache miss or incompatible export uses the exact live builder. */ }
}
export async function fetchArchitecture(id){
 if(layers.has(id))return;
 const abort=new AbortController();
 const loading=Promise.all(['routes','visibility','lod'].map(kind=>loadBake(id,kind,abort.signal)));
 const r=await fetch(new URL('./architecture/'+id+'.bin',import.meta.url));
 if(!r.ok)throw Error(id+' HTTP '+r.status);
 const raw=await r.arrayBuffer();
 const zipped=new Uint8Array(raw)[0]===31;
 supplyArchitecture(id,zipped?await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():raw);
 let timer;
 try{await Promise.race([loading,new Promise(resolve=>{timer=setTimeout(resolve,350);})]);}
 finally{clearTimeout(timer);abort.abort();}
}

export function architectureBatches(reader,id){
 const groups=reader.getUint32(0,true);
 // Combine nearby 24 m export tiles on the same floor before allocating GPU
 // buffers. Keep ground paving (survives collapse) and each bus target separate.
 const cells=new Map(),batches=[];
 let offset=4;
 for(let j=0;j<groups;j++){
   const header=reader.getUint32(offset,true),target=header>>>23;
   const n=header&0x7fffff,len=reader.getUint32(offset+4,true);offset+=8;
   const part={offset,n,len};
   offset+=n*12+len*4;
   if(target){batches.push({target,n,len,parts:[part]});continue;}
   // Positions are packed at 200 units/m. The exporter keys each tile by
   // the first triangle's first vertex. Limit BVH build work per batch.
   const x=Math.floor(reader.getInt16(part.offset,true)/9600);
   const z=Math.floor(reader.getInt16(part.offset+4,true)/9600);
   const floor=id==='womb'?Math.floor((reader.getInt16(part.offset+2,true)+10)/840):0;
   // Match the .35 m cutoff used by createBuildingCollapse.
   let ground=true;
   for(let v=0;v<n;v++)if(reader.getInt16(part.offset+12*v+2,true)>70){ground=false;break;}
   const key=[x,z,floor,ground].join(',');
   let batch=cells.get(key);
   if(!batch||batch.len+len>12000*3){
     batch={target:0,n:0,len:0,parts:[]};cells.set(key,batch);batches.push(batch);
   }
   batch.n+=n;batch.len+=len;batch.parts.push(part);
 }
 if(offset!==reader.byteLength)throw Error('Unexpected mesh length '+id);
 return batches;
}

// The Blender exporter packs coloured corners, including AO and light spill.
// All parts of a batch share a single opaque material and one index buffer.
function assemble(T,id,world,targets){
 const raw=layers.get(id);
 if(!raw){
   if(graphics.renderer)throw Error('Missing architecture '+id);
   return 0; // Server-side physics and pathfinding can run without rendering.
 }
 const reader=new DataView(raw);
 const material=graphics.T?new T.MeshBasicNodeMaterial({vertexColors:true,side:T.DoubleSide}):
   new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
 if(graphics.T){
   const {vec3,vec4,normalView,dot,positionViewDirection,output,smoothstep,positionWorld,normalLocal,fwidth}=T.TSL;
   const nv=dot(normalView,positionViewDirection).abs().clamp();
   const edge=nv.oneMinus().pow(4).mul(.042);
   const l=dot(output.rgb,vec3(.2126,.7152,.0722));
   const shade=smoothstep(.045,.58,l).mul(.115).add(.965);
   // World-space tile joints fade out before their screen coverage goes subpixel.
   const tile=positionWorld.xz.mul(id==='womb'?1.25:id==='trc'?.535:.72);
   const d=tile.fract().sub(.5).abs().oneMinus().sub(.5);
   const width=fwidth(tile).add(.0002);
   const line=d.div(width).min(1);
   const grid=line.x.min(line.y).oneMinus().mul(smoothstep(.008,.065,width.x.max(width.y)).oneMinus());
   const surface=normalLocal.y.abs().smoothstep(.975,.999);
   const joint=grid.mul(surface).mul(.24).oneMinus();
   material.outputNode=vec4(output.rgb.mul(shade).mul(joint).add(vec3(.4,.72,1).mul(edge).mul(smoothstep(.018,.27,l))),output.a);
 }
 const batches=architectureBatches(reader,id),meshes=[];
 for(const [j,{n,len,target,parts}] of batches.entries()){
   const p=new Float32Array(n*3),normal=new Int8Array(n*3),color=new Float32Array(n*3);
   const index=n<65535?new Uint16Array(len):new Uint32Array(len);
   let vertex=0,cursor=0;
   for(const part of parts){
     let at=part.offset;
     const start=vertex;
     for(let i=0;i<part.n;i++,at+=12,vertex++){
       for(let k=0;k<3;k++){
         p[vertex*3+k]=reader.getInt16(at+k*2,true)/200;
         normal[vertex*3+k]=reader.getInt8(at+6+k);
         color[vertex*3+k]=(reader.getUint8(at+9+k)/160)**2;
       }
     }
     const source=new Uint32Array(raw,at,part.len);
     for(let k=0;k<part.len;k++)index[cursor++]=start+source[k];
   }
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.BufferAttribute(p,3));
   g.setAttribute('normal',new T.BufferAttribute(normal,3,true));
   g.setAttribute('color',new T.BufferAttribute(color,3));
   g.setIndex(new T.BufferAttribute(index,1));
   g.computeBoundingSphere();
   const mesh=new T.Mesh(g,material);mesh.matrixAutoUpdate=false;mesh.userData.solid=true;
   if(target){
     if(!targets[target-1]||targets[target-1].nodes.length)throw Error('Invalid bus target '+target);
     targets[target-1].nodes.push(mesh);
   }
   mesh.name=id+' / architecture '+j;world.add(mesh);meshes.push(mesh);
 }
 if(targets.some(g=>!g.nodes.length))throw Error('Missing bus target mesh '+id);
 if(visibility.has(id))world.sectorView=createSectorView(T,meshes,raw,visibility.get(id),graphics.economy?detail.get(id):null,batches);
 return batches.length;
}

export function createRebuilt(T,scene,id){
 const plan=plans[id],world=new T.Group();
 world.name=names[id];scene.add(world);
 const [width,depth]=plan.size,bounds={minX:-width/2,maxX:width/2,minZ:-depth/2,maxZ:depth/2};
 const colliders=[],mapShapes=[],club=id==='womb',indoor=club;
 const floorIndex=y=>Math.max(0,Math.min(3,Math.floor((y+.18)/4.2)));
 const floors=club?['玄関・バー','メイン / A','音響卓・CT','サブ / B'].map((n,i)=>({id:i+1,name:(i+1)+'F / '+n,y:i*4.2})):undefined;
 const add=(kind,minX,minZ,maxX,maxZ,base,height,rings=[])=>{
   const c={kind:kind==='envelope'?'building':kind,base,height,minX,minZ,maxX,maxZ};
   if(rings.length){c.polygon=rings[0];if(rings.length>1)c.holes=rings.slice(1);}
   colliders.push(c);
   if((kind==='building'||kind==='cover'||kind==='door')&&base>=0&&(!club||height-base<5)){
     const high=!club&&base>1;
     mapShapes.push({polygon:c.polygon||rect(minX,minZ,maxX,maxZ),base,height,kind:high?'overhead':kind,
       color:high?'#93abad':kind==='cover'?'#7c969a':kind==='door'?'#d7a15f':'#4d6064',floor:floorIndex(base)+1});
   }
   return c;
 };
 // Display continuous outlines. Only the collision broad phase needs tiles.
 for(const [kind,y,[polygon,...holes]] of plan.overview){
   mapShapes.push({kind,polygon,holes,color:kind==='building'?'#4d6064':'#93abad',floor:floorIndex(y)+1});
 }
 // Match each ground-level object to its own minimap and collision entry.
 // Keep this catalog in snapshot order even on a headless host.
 const targets=(plan.busTargets||[]).map(i=>({id:'prop-'+i,precise:true,colliders:[],bounds:[],nodes:[],parts:[],shapes:[]}));
 const byShape=new Map(plan.busTargets?.map((i,k)=>[i,targets[k]]));
 for(const [i,row] of plan.shapes.entries()){
   const first=mapShapes.length,c=add(...row),target=byShape.get(i);
   if(target){
     target.colliders.push(c);target.bounds.push(c);
     target.shapes=mapShapes.slice(first);
   }
 }
 const ramps=plan.ramps.map(([minX,minZ,maxX,maxZ,base,height,direction,axis],i)=>{
   const ramp={minX,minZ,maxX,maxZ,base,height,direction,axis,id:'stair-'+i};
   // Match the visible treads for bullets. Support stays continuous for movement.
   const steps=Math.ceil(height/.17);
   for(let j=0;j<steps;j++){
     const a=j/steps,b=(j+1)/steps;
     const dx=maxX-minX,dz=maxZ-minZ;
     const top=base+height*(direction<0?1-a:b);
     const c=axis==='x'?add('stairs',minX+dx*a,minZ,minX+dx*b,maxZ,base-.2,top):
       add('stairs',minX,minZ+dz*a,maxX,minZ+dz*b,base-.2,top);
     c.movementRamp=ramp;
   }
   for(let f=floorIndex(base);f<=floorIndex(base+height);f++)mapShapes.push({polygon:rect(minX,minZ,maxX,maxZ),kind:'stairs',floor:f+1,color:'#8daabe'});
   return ramp;
 });
 const doors=[],doorMeshes=new Map();
 for(const [key,x,z,width] of plan.doors){
   const c=add('door',x-.105,z-width/2,x+.105,z+width/2,0,2.9);c.doorId=key;
   doors.push({id:key,x,z,width,y:0,axis:'z',label:'搬送シャッター'});
   const group=new T.Group(),leaf=new T.Mesh(new T.BoxGeometry(.21,2.9,width),new T.MeshStandardMaterial({color:'#c77539'}));
   group.position.set(x,0,z);leaf.position.y=1.45;leaf.userData.trcDoor=key;
   const rail=new T.BoxGeometry(.225,.066,width-.04);
   const stripes=new T.InstancedMesh(rail,new T.MeshBasicMaterial({color:'#533f44'}),6);
   for(const [i,n] of [-3,-2,-1,1,2,3].entries())stripes.setMatrixAt(i,new T.Matrix4().makeTranslation(0,n*.36,0));
   const center=new T.Mesh(rail,new T.MeshBasicMaterial({color:'#ffe09a'}));
   stripes.userData.trcDoor=center.userData.trcDoor=key;
   leaf.add(stripes,center);
   group.add(leaf);world.add(group);doorMeshes.set(key,{group,leaf,amount:0});
 }
 const ladders=plan.ladders.map(([id,x,z,height,a,b])=>({id,x,z,height,exit:{x:a,z:b,y:height}}));
 const landmarks=plan.marks.map(([id,name,x,z,y,yaw])=>({id,name,x,z,y,yaw}));
 const sites=plan.sites.map(([id,name,x,z,y,polygon])=>({
   id,name,x,y,z,radius:4,polygon,...(club?{floor:floorIndex(y)+1}:{}),
   plantPositions:[[0,0],[-2,1.3],[2,-1.3]].map(([u,v],i)=>({id:id+'-'+i,style:['open','cover','deep'][i],x:x+u,y,z:z+v}))
 }));
 const spawns=p=>[0,-2,2,-4,4].map(dx=>({...pos(p),x:p[0]+dx}));
 const teamSpawns={attack:spawns(plan.start[0]),defend:spawns(plan.start[1])};
 const buy=p=>({...p,minX:p.x-5.4,maxX:p.x+5.4,minZ:p.z-2.2,maxZ:p.z+2.2,minY:p.y,radius:5.3});
 const spawn={...teamSpawns.attack[0],yaw:0};
 // Reserve a clear firing lane away from spawn cover, gates and moving buses.
 const [sx,sz,step]=({womb:[-6.6,27,1.15],trc:[-9,61,2.2],hashimoto:[0,63,2.5],hirakata:[0,70,2.4]})[id];
 const rangeArea={spawn:{x:sx,z:sz,y:0,yaw:0},
   targets:[-1,1,0,-2,2].map((n,i)=>({x:sx+n*step,y:0,z:sz-(club?6:8)+i%2}))};
 const collision=createCollisionIndex(colliders,5,routes.get(id)?.grid);
 const count=assemble(T,id,world,targets);
 // The flat floor survives the collapse even when one batch contains both
 // the pavement and a load-bearing wall.
 const collapseFloor=new T.Mesh(new T.PlaneGeometry(width,depth),new T.MeshBasicMaterial({color:club?'#443952':'#958f89'}));
 collapseFloor.rotation.x=-Math.PI/2;collapseFloor.position.y=-.014;collapseFloor.visible=false;
 collapseFloor.userData.solid=false;world.add(collapseFloor);
 const map={id,collapseFloor,variantId:id+'-v3',rebuilt:true,name:names[id],shortName:id.toUpperCase(),world,bounds,combatBounds:bounds,
   colliders,collision,mapShapes,ramps,sites,teamSpawns,spawn,practiceSpawn:spawn,enemySpawns:teamSpawns.defend,spawnYaw:{attack:0,defend:club?0:Math.PI},
   buyAreas:{attack:buy(spawn),defend:buy(teamSpawns.defend[0])},minY:id==='trc'?-4:0,maxActorY:club?16.55:18,indoor,layeredNavigation:true,
   landmarks,floors,floorIndex:club?floorIndex:undefined,zones:landmarks.map(l=>({...l,radius:6,minY:l.y-.4,maxY:l.y+2.5})),
   callouts:landmarks.map(l=>({name:l.name,label:{text:l.name,x:l.x,z:l.z},floor:floorIndex(l.y)+1})),
   lanes:plan.lanes.map(([name,points],i)=>({id:'lane-'+i,name,points:points.map(pos)})),routeCopy:hints[id],ladders,
   menuCamera:{position:plan.camera[0],target:plan.camera[1]},
   rangeArea,
   renderLighting:club?{hemisphere:1.38,sun:1.15}:{hemisphere:1.65,sun:2.5},
   stats:{mode:'arena',width,depth,area:width*depth,sites:2,routes:plan.lanes.length,collisionShapes:colliders.length,renderBatches:count},
   floorBaseAt(x,z){return id==='trc'&&!world.userData.bomberCollapsed&&x>=36&&z>=-28&&z<=28?-4:0;},
   ...walkSurface(world,collision,plan.ducts),ducts:plan.ducts,routeBake:routes.get(id)
 };
 if(club)map.gates=plan.gates.map(([id,a,b])=>({id,entry:pos(a),exit:pos(b),entranceWall:{...pos(a),z:a[1]-.6},exitWall:pos(b),yaw:Math.PI,from:id==='lift'?1:4,to:id==='lift'?3:2}));
 if(id==='trc'){
   map.traversal=createTrcTraversal(map,{doorMeshes,doorSpecs:doors,ladders,routes:{}});
   map.tactical={flanks:[{points:[[47,27],[47,11],[40,5],[40,-8],[47,-13],[47,-26]]}]};
   map.drops=[{id:'gallery',from:{x:-43,z:-29.5,y:3.6},to:{x:-43,z:-31.5,y:0}}];
 }
 if(id==='hirakata'){
   map.destruction=createBusDestruction(T,world,colliders,mapShapes,targets,collision,ramps,{legacyMasks:false});
   const points=ovalRoute(...plan.busLoop);
   map.traffic=createTrafficClock([{id:'south-1',points,offset:0},{id:'south-2',points,offset:47}],{bounds});
   map.busModels=createBusModels(T,world,map.traffic);map.busModels.update(0);
 }
 world.updateMatrixWorld(true);
 return map;
}
