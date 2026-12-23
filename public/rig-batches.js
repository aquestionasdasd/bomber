// A colour-only proxy for opaque sibling meshes attached to the same joint.
// Keep the original meshes for animation, equipment, aiming and hit-zone rays.
export function batchAvatar(T,root){
 const batches=[];
 const parents=[];
 root.traverse(p=>{if(p.children.length>=2)parents.push(p);});
 for(const parent of parents){
  const groups=new Map();
  for(const o of parent.children){
   const m=o.material,g=o.geometry;
   if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||o.children.length||!o.visible||
      m?.type!=='MeshStandardMaterial'||m.transparent||m.vertexColors||m.opacity!==1||
      m.alphaTest||m.flatShading||m.wireframe||m.polygonOffset||!m.depthWrite||!m.depthTest||
      Object.values(m).some(v=>v?.isTexture)||Object.keys(g.morphAttributes).length||
      !g.attributes.normal||g.drawRange.count!==Infinity||g.drawRange.start!==0)continue;
   if(o.matrixAutoUpdate)o.updateMatrix();
   if(o.matrix.determinant()<=0)continue;
   const key=[m.roughness,m.metalness,m.side,m.emissive.r,m.emissive.g,m.emissive.b,m.emissiveIntensity,
    m.fog,m.toneMapped,m.depthFunc,o.renderOrder,o.layers.mask,o.castShadow,o.receiveShadow].join();
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(o);
  }
  for(const items of groups.values()){
   if(items.length<2)continue;
   let n=0,count=0;
   for(const {geometry:g} of items){n+=g.attributes.position.count;count+=g.index?.count??g.attributes.position.count;}
   const p=new T.BufferAttribute(new Float32Array(n*3),3),normal=new T.BufferAttribute(new Float32Array(n*3),3);
   const color=new T.BufferAttribute(new Float32Array(n*3),3),index=n<65535?new Uint16Array(count):new Uint32Array(count);
   let a=0,b=0;
   const point=new T.Vector3(),mat=new T.Matrix3();
   for(const o of items){
    const g=o.geometry,c=o.material.color;
    mat.getNormalMatrix(o.matrix);
    for(let i=0;i<(g.index?.count??g.attributes.position.count);i++)index[b++]=a+(g.index?g.index.getX(i):i);
    for(let i=0;i<g.attributes.position.count;i++,a++){
     point.fromBufferAttribute(g.attributes.position,i).applyMatrix4(o.matrix);
     p.setXYZ(a,point.x,point.y,point.z);
     point.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(mat);
     normal.setXYZ(a,point.x,point.y,point.z);color.setXYZ(a,c.r,c.g,c.b);
    }
   }
   const geometry=new T.BufferGeometry(),first=items[0],material=first.material.clone();
   geometry.setAttribute('position',p);geometry.setAttribute('normal',normal);
   geometry.setAttribute('color',color);geometry.setIndex(new T.BufferAttribute(index,1));geometry.computeBoundingSphere();
   material.vertexColors=true;material.color.setRGB(1,1,1);
   const proxy=new T.Mesh(geometry,material);
   proxy.visible=false;proxy.matrixAutoUpdate=false;proxy.raycast=()=>{};
   proxy.layers.mask=first.layers.mask;proxy.renderOrder=first.renderOrder;proxy.castShadow=first.castShadow;proxy.receiveShadow=first.receiveShadow;
   parent.add(proxy);
   const poses=items.map(o=>o.matrix.clone()),colors=items.map(o=>o.material.color.clone());
   batches.push({items,proxy,poses,colors,material,geometry});
  }
 }
 return batches;
}

export function activateBatches(batches,hidden,shown){
 outer:for(const {items,proxy,poses,colors,joint} of batches){
  if(!proxy.parent?.visible)continue;
  for(let i=0;i<items.length;i++){
   const o=items[i];
   if(!o.visible||!o.material.color.equals(colors[i]))continue outer;
   if(joint?(!o.parent?.visible||o.parent.parent!==proxy.parent):o.parent!==proxy.parent)continue outer;
   const m=o.material,ref=proxy.material;
   if(m.opacity!==ref.opacity||m.transparent!==ref.transparent||m.emissiveIntensity!==ref.emissiveIntensity||
      !m.emissive.equals(ref.emissive)||m.roughness!==ref.roughness||m.metalness!==ref.metalness||!m.visible)continue outer;
   if(o.matrixAutoUpdate)o.updateMatrix();
   if(joint){
    joint.multiplyMatrices(o.parent.matrix,o.matrix);
    if(joint.determinant()<=0)continue outer;
    proxy.setMatrixAt(i,joint);
   }else if(!o.matrix.equals(poses[i]))continue outer;
  }
  if(joint){proxy.instanceMatrix.needsUpdate=true;proxy.computeBoundingSphere();}
  for(const o of items){o.visible=false;hidden.push(o);}
  proxy.visible=true;shown.push(proxy);
 }
}
