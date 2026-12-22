// Only immutable, opaque rectangular slabs can reject a model. Doors, railings,
// effects and destructible station modules never qualify.
function join(solids,lo,hi){
  const axes=['minX','maxX','base','height','minZ','maxZ'].filter(k=>k!==lo&&k!==hi);
  const buckets=new Map(),out=[];
  for(const c of solids){
    const id=axes.map(k=>c[k]).join(',');
    if(!buckets.has(id))buckets.set(id,[]);
    buckets.get(id).push(c);
  }
  for(const list of buckets.values()){
    list.sort((a,b)=>a[lo]-b[lo]);
    let prev;
    for(const c of list){
      if(prev&&prev[hi]>=c[lo])prev[hi]=Math.max(prev[hi],c[hi]);
      else{prev=c;out.push(prev);}
    }
  }
  return out;
}
export function occlusionWalls(map){
  if(!map.rebuilt&&!['trc','womb'].includes(map.id))return [];
  const solid=new Set(['building','upper-wall','partition','service-block','surface']);
  const removable=map.destruction?.damageable;
  let boxes=map.colliders.filter(b=>solid.has(b.kind)&&!removable?.has(b)&&!b.polygon&&!b.movementRamp).map(b=>({
    minX:b.minX,maxX:b.maxX,minZ:b.minZ,maxZ:b.maxZ,base:b.base||0,height:b.height}));
  for(const [a,b]of [['minX','maxX'],['minZ','maxZ'],['base','height']])boxes=join(boxes,a,b);
  // REBUILD cover is convex. If all four corners lie inside its footprint,
  // the complete inner rectangle is opaque up to the start of the bevel.
  if(map.rebuilt)for(const c of map.colliders){
    if(c.kind!=='cover'||!c.polygon||c.holes||c.disabled||removable?.has(c))continue;
    for(const fraction of [.8,.6,.4]){
      const dx=(c.maxX-c.minX)*(1-fraction)/2,dz=(c.maxZ-c.minZ)*(1-fraction)/2;
      const minX=c.minX+dx,maxX=c.maxX-dx,minZ=c.minZ+dz,maxZ=c.maxZ-dz;
      if(![minX,maxX].every(x=>[minZ,maxZ].every(z=>map.collision.overlaps(c,x,z,0))))continue;
      boxes.push({minX,maxX,minZ,maxZ,base:c.base+.015,height:c.height-.09});
      break;
    }
  }
  return boxes.filter(b=>Math.max(b.maxX-b.minX,b.maxZ-b.minZ)>2);
}

// Project the complete padded actor box onto an interior slice of one wall.
// If its silhouette straddles even one edge, draw the entire model.
function fits(eye,delta,r,near,far,lo,hi){
  const a=delta-r,b=delta+r;
  return eye+a*(a<0?far:near)>lo+.02 && eye+b*(b<0?near:far)<hi-.02;
}
function slice(eye,d,r,lo,hi,e1,d1,r1,l1,h1,e2,d2,r2,l2,h2){
  const distance=d>0?lo-eye+.012:eye-hi+.012;
  const span=Math.abs(d);
  if(distance<.02||distance+r>=span)return false;
  const near=distance/(span+r),far=distance/(span-r);
  return fits(e1,d1,r1,near,far,l1,h1)&&fits(e2,d2,r2,near,far,l2,h2);
}
export function hiddenByWall(walls,eye,p){
  const dx=p.x-eye.x,dy=p.y+1-eye.y,dz=p.z-eye.z;
  if(dx*dx+dy*dy+dz*dz<49)return false;
  const r=2.3,h=1.65;
  for(const b of walls){
    if(slice(eye.x,dx,r,b.minX,b.maxX,eye.y,dy,h,b.base,b.height,eye.z,dz,r,b.minZ,b.maxZ)||
       slice(eye.z,dz,r,b.minZ,b.maxZ,eye.y,dy,h,b.base,b.height,eye.x,dx,r,b.minX,b.maxX)||
       slice(eye.y,dy,h,b.base,b.height,eye.x,dx,r,b.minX,b.maxX,eye.z,dz,r,b.minZ,b.maxZ))return true;
  }
  return false;
}

export function drawMatch(renderer,scene,camera,map,bots){
  if(!map.renderWalls?.length||map.world.userData.bomberCollapsed||!map.world.visible){
    renderer.render(scene,camera);return;
  }
  const hidden=map.renderHidden;
  try{
    for(const bot of bots){
      const g=bot.group;
      if(bot.alive&&g?.visible&&!bot.kit?.knivesActive&&hiddenByWall(map.renderWalls,camera.position,g.position)){
        g.visible=false;hidden.push(g);
      }
    }
    renderer.render(scene,camera);
  }finally{
    // HUD, the secondary camera and all simulation queries keep the whole roster.
    for(const g of hidden)g.visible=true;
    hidden.length=0;
  }
}
