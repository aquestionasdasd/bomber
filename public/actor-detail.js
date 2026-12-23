// Reuse the original positions, normals and UVs, retaining seams and extrema.
// Only full latitude/longitude body spheres are eligible. Do not touch heads,
// weapon sights, transparent surfaces, or the raycast geometry.
const levels=new WeakMap();
function lowSphere(T,source,level){
 const {widthSegments:w,heightSegments:h}=source.parameters;
 const nx=[0,16,12,8][level],ny=[0,12,8,6][level];
 if(w<=nx&&h<=ny)return source;
 const indices=[];
 const x=i=>Math.round(i*w/Math.min(w,nx));
 const y=i=>Math.round(i*h/Math.min(h,ny))*(w+1);
 for(let j=0;j<Math.min(h,ny);j++)for(let i=0;i<Math.min(w,nx);i++){
  const a=y(j)+x(i+1),b=y(j)+x(i),c=y(j+1)+x(i),d=y(j+1)+x(i+1);
  if(j)indices.push(a,b,d);
  if(j+1<Math.min(h,ny))indices.push(b,c,d);
 }
 const g=new T.BufferGeometry();
 g.attributes=source.attributes;g.boundingSphere=source.boundingSphere;
 g.setIndex(indices);
 return g;
}
export function sphereDetails(T,root,batches){
 const combined=new Set(batches.flatMap(b=>b.items)),details=[];
 root.traverse(o=>{
  const g=o.geometry,p=g?.parameters;
  if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||o.userData.head||o.material.transparent||
     combined.has(o)||g?.type!=='SphereGeometry'||!p||p.thetaStart!==0||p.thetaLength!==Math.PI||
     p.phiLength!==Math.PI*2||g.index?.count!==6*p.widthSegments*(p.heightSegments-1)||
     g.attributes.position.count!==(p.widthSegments+1)*(p.heightSegments+1)||
     (p.widthSegments<=8&&p.heightSegments<=6))return;
  if(!levels.has(g)){
   const variants=[g,...[1,2,3].map(n=>lowSphere(T,g,n))];
   levels.set(g,variants);
   g.addEventListener('dispose',()=>{
    for(const v of variants)if(v!==g)v.dispose();
    levels.delete(g);
   });
  }
  details.push({mesh:o,levels:levels.get(g)});
 });
 // Only combine exact copies under direct avatar joints. Use the same
 // source sphere for LOD, including normal, UV and winding.
 const bins=new Map();
 for(const item of details){
  const o=item.mesh,m=o.material,g=o.geometry;
  if(o.parent.parent!==root||o.parent.matrixAutoUpdate||o.children.length||
     m.type!=='MeshStandardMaterial'||m.vertexColors||m.opacity!==1||m.alphaTest||
     m.wireframe||m.flatShading||!m.depthTest||!m.depthWrite||m.polygonOffset||
     Object.values(m).some(v=>v?.isTexture))continue;
  const key=[g.attributes.position.count,g.parameters.widthSegments,g.parameters.radius,
   m.side,m.roughness,m.metalness,m.emissive.getHex(),m.emissiveIntensity,m.fog,m.toneMapped,
   o.castShadow,o.receiveShadow,o.renderOrder,o.layers.mask].join();
  if(!bins.has(key))bins.set(key,[]);
  bins.get(key).push(item);
 }
 const same=(a,b)=>a===b||a.length===b.length&&a.every((x,i)=>x===b[i]);
 for(const group of bins.values()){
  if(group.length<4)continue;
  const items=group.map(t=>t.mesh),first=items[0],geometry=first.geometry;
  if(items.some(o=>!same(o.geometry.index.array,geometry.index.array)||
   ['position','normal','uv'].some(k=>!o.geometry.attributes[k]||
    !same(o.geometry.attributes[k].array,geometry.attributes[k].array))))continue;
  const material=first.material.clone();
  material.color.setRGB(1,1,1);
  const proxy=new T.InstancedMesh(geometry,material,items.length);
  proxy.instanceMatrix.setUsage(T.DynamicDrawUsage);
  proxy.visible=false;proxy.matrixAutoUpdate=false;proxy.raycast=()=>{};
  proxy.castShadow=first.castShadow;proxy.receiveShadow=first.receiveShadow;
  proxy.renderOrder=first.renderOrder;proxy.layers.mask=first.layers.mask;
  const colors=items.map(o=>o.material.color.clone());
  colors.forEach((c,i)=>proxy.setColorAt(i,c));
  root.add(proxy);
  batches.push({items,proxy,colors,material,joint:new T.Matrix4()});
  details.push({mesh:proxy,levels:group[0].levels});
 }
 return details;
}

export function activateDetail(bot,eye,restore){
 const visual=bot.visual,items=visual.sphereDetails;
 if(!items?.length)return;
 const p=bot.group.position,d=Math.hypot(eye.x-p.x,eye.y-p.y-1,eye.z-p.z);
 let n=visual.detailLevel||0;
 while(n<3&&d>[18,36,62][n])n++;
 while(n>0&&d<[0,16,34,60][n])n--;
 visual.detailLevel=n;
 if(n)for(const item of items){
  if(!item.mesh.visible||item.mesh.geometry!==item.levels[0]||item.levels[n]===item.levels[0])continue;
  restore.push(item);
  item.mesh.geometry=item.levels[n];
 }
}
