// CPU-only BVH for immutable environment triangles. Three keeps its own
// intersection routine, UVs, material sides and winding. Neither the GPU index
// nor the source draw range is modified, including while a door is moving.
const trees=new WeakMap();
function build(T,source){
  const position=source.getAttribute('position'),index=source.index?.array;
  const n=(index?.length??position.count)/3;
  const order=new Uint32Array(n),bounds=new Float32Array(6*n);
  for(let i=0;i<n;i++){
    order[i]=i;
    const a=index?index[3*i]:3*i,b=index?index[3*i+1]:a+1,c=index?index[3*i+2]:a+2;
    for(let k=0;k<3;k++){
      const x=position.getComponent(a,k),y=position.getComponent(b,k),z=position.getComponent(c,k);
      bounds[i*6+k]=Math.min(x,y,z);bounds[i*6+k+3]=Math.max(x,y,z);
    }
  }
  function branch(start,end,depth){
    const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
    for(let i=start;i<end;i++){
      const j=order[i]*6;
      for(let k=0;k<3;k++){
        low[k]=Math.min(low[k],bounds[j+k]);high[k]=Math.max(high[k],bounds[j+k+3]);
      }
    }
    const box=new T.Box3(new T.Vector3(...low),new T.Vector3(...high)).expandByScalar(1e-5);
    if(end-start<=48||depth>=24)return {box,start:start*3,count:(end-start)*3};
    let axis=0;
    for(let k=1;k<3;k++)if(high[k]-low[k]>high[axis]-low[axis])axis=k;
    const mid=low[axis]+high[axis];
    let cut=start;
    for(let i=start;i<end;i++){
      const j=order[i]*6+axis;
      if(bounds[j]+bounds[j+3]<mid){
        const a=order[i];order[i]=order[cut];order[cut++]=a;
      }
    }
    if(cut===start||cut===end)cut=(start+end)>>>1;
    return {box,left:branch(start,cut,depth+1),right:branch(cut,end,depth+1)};
  }
  const root=branch(0,n,0);
  const sorted=new Uint32Array(3*n);
  for(let i=0;i<n;i++)for(let k=0;k<3;k++)sorted[i*3+k]=index?index[order[i]*3+k]:order[i]*3+k;
  const geometry=new T.BufferGeometry();
  geometry.attributes=source.attributes;
  geometry.setIndex(new T.BufferAttribute(sorted,1));
  geometry.boundingSphere=root.box.getBoundingSphere(new T.Sphere());
  return {geometry,root,order,position,version:position.version,index,revision:source.index?.version};
}

export function accelerateStage(T,world,defer=false){
  const inverse=new T.Matrix4(),ray=new T.Ray(),proxy=new T.Mesh(),scratch=new T.Vector3();
  const native=T.Mesh.prototype.raycast;
  let count=0;
  function indexedRaycast(caster,hits){
    const tree=trees.get(this.geometry);
    if(!tree||tree.position!==this.geometry.attributes.position||tree.position.version!==tree.version||
      tree.index!==this.geometry.index?.array||tree.revision!==this.geometry.index?.version||
      this.geometry.drawRange.count!==Infinity||Array.isArray(this.material))return native.call(this,caster,hits);
    const {geometry,root,order}=tree;
    ray.copy(caster.ray).applyMatrix4(inverse.copy(this.matrixWorld).invert());
    if(!ray.intersectsBox(root.box))return;
    proxy.material=this.material;proxy.geometry=geometry;proxy.matrixWorld.copy(this.matrixWorld);
    const far=caster.far*scratch.copy(caster.ray.direction).applyMatrix3(linear.setFromMatrix4(inverse)).length();
    const visit=node=>{
      if(!node.box.containsPoint(ray.origin)&&(!ray.intersectBox(node.box,scratch)||ray.origin.distanceToSquared(scratch)>far*far))return;
      if(node.left){visit(node.left);visit(node.right);return;}
      geometry.setDrawRange(node.start,node.count);
      const first=hits.length;
      native.call(proxy,caster,hits);
      for(let i=first;i<hits.length;i++){
        const hit=hits[i];hit.object=this;hit.faceIndex=order[hit.faceIndex];
      }
    };
    visit(root);
  }
  const linear=new T.Matrix3();
  const queue=[];
  world.traverse(m=>{
    if(!m.isMesh||m.isInstancedMesh||m.isSkinnedMesh||m.raycast!==native||Array.isArray(m.material))return;
    const g=m.geometry;
    if(!g?.attributes.position||g.drawRange.start||g.drawRange.count!==Infinity||
      g.morphAttributes.position||g.attributes.position.isInterleavedBufferAttribute||
      (g.index?.count??g.attributes.position.count)<900)return;
    queue.push(m);
  });
  const step=()=>{
    const until=defer?performance.now()+3:Infinity;
    while(queue.length){
      const m=queue.pop(),g=m.geometry;
      if(!trees.has(g))trees.set(g,build(T,g));
      m.raycast=indexedRaycast;count++;
      if(defer&&performance.now()>until)break;
    }
    if(queue.length)schedule(step);
  };
  // Native raycasting remains active until each mesh's index is complete.
  const schedule=fn=>typeof requestIdleCallback==='function'?requestIdleCallback(fn,{timeout:250}):setTimeout(fn,12);
  if(defer)schedule(step);
  else step();
  return count;
}
