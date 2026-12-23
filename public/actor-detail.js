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
  if(item.mesh.geometry!==item.levels[0]||item.levels[n]===item.levels[0])continue;
  restore.push(item);
  item.mesh.geometry=item.levels[n];
 }
}
