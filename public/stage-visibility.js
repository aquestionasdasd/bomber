import {activateDetail} from './actor-detail.js';
import {activateBatches} from './rig-batches.js';
// Merge only fixed opaque slabs. Destructible cover tracks the live mesh separately.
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
  const targets=new Map();
  if(map.rebuilt&&removable)for(const g of map.destruction.groups){
    if(g.nodes.length===1)for(const c of g.colliders)targets.set(c,g.nodes[0]);
  }
  if(map.rebuilt)for(const c of map.colliders){
    if(c.kind!=='cover'||!c.polygon||c.holes||c.disabled)continue;
    const target=targets.get(c);
    if(removable?.has(c)&&!target)continue;
    for(const fraction of [.8,.6,.4]){
      const dx=(c.maxX-c.minX)*(1-fraction)/2,dz=(c.maxZ-c.minZ)*(1-fraction)/2;
      const minX=c.minX+dx,maxX=c.maxX-dx,minZ=c.minZ+dz,maxZ=c.maxZ-dz;
      if(![minX,maxX].every(x=>[minZ,maxZ].every(z=>map.collision.overlaps(c,x,z,0))))continue;
      boxes.push({minX,maxX,minZ,maxZ,base:c.base+.015,height:c.height-.09,target});
      break;
    }
  }
  // The high end of each REBUILD stair is a double-sided opaque panel.
  // Keep the upper .22 m reveal clear and never assume the underside is solid.
  if(map.rebuilt)for(const r of map.ramps){
    const panel={minX:r.minX,maxX:r.maxX,minZ:r.minZ,maxZ:r.maxZ,
      base:r.base,height:r.base+r.height-.22};
    const axis=r.axis==='x'?'X':'Z';
    panel['min'+axis]=panel['max'+axis]=r[(r.direction>0?'max':'min')+axis];
    boxes.push(panel);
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
  const distance=(d>0?lo-eye:eye-hi)+(lo===hi?0:.012);
  const span=Math.abs(d);
  if(distance<.02||distance+r>=span)return false;
  const near=distance/(span+r),far=distance/(span-r);
  return fits(e1,d1,r1,near,far,l1,h1)&&fits(e2,d2,r2,near,far,l2,h2);
}
export function hiddenByWall(walls,eye,p,minY=-Infinity){
  // Clip only padding below the lowest playable floor. Upper floors and
  // the TRC basement still need clearance for views from underneath.
  const bottom=Math.max(p.y-.65,minY),h=(p.y+2.65-bottom)*.5,r=2.3;
  const dx=p.x-eye.x,dy=bottom+h-eye.y,dz=p.z-eye.z;
  if(dx*dx+dy*dy+dz*dz<49)return false;
  for(const b of walls){
    if(b.target&&!b.target.visible)continue;
    if(slice(eye.x,dx,r,b.minX,b.maxX,eye.y,dy,h,b.base,b.height,eye.z,dz,r,b.minZ,b.maxZ)||
       slice(eye.z,dz,r,b.minZ,b.maxZ,eye.y,dy,h,b.base,b.height,eye.x,dx,r,b.minX,b.maxX)||
       slice(eye.y,dy,h,b.base,b.height,eye.x,dx,r,b.minX,b.maxX,eye.z,dz,r,b.minZ,b.maxZ))return true;
  }
  return false;
}

// The REBUILD view uses baked shadows. Avoid walking inactive character
// rigs, holstered weapons and dormant FX for every mouse-driven frame.
// Only the main colour pass borrows this state. Hit tests, secondary views
// and explicit updateMatrixWorld() calls retain Three's normal traversal.
function updateVisible(node){
  node.updateWorldMatrix(false,false,true);
}
function drawColour(renderer,scene,camera,map){
  if(!map.rebuilt||!renderer.backend||!scene.matrixWorldAutoUpdate||camera.parent!==scene||!camera.visible){
    renderer.render(scene,camera);
    return;
  }
  scene.traverseVisible(updateVisible);
  scene.matrixWorldAutoUpdate=false;
  try{renderer.render(scene,camera);}
  finally{scene.matrixWorldAutoUpdate=true;}
}

export function drawMatch(renderer,scene,camera,map,bots){
  if(!map.renderWalls?.length||map.world.userData.bomberCollapsed||!map.world.visible){
    renderer.render(scene,camera);return;
  }
  const hidden=map.renderHidden,shown=map.renderShown??=[],restore=map.restoreDetail??=[];
  // Rebuilt static architecture uses baked light; its meshes never cast
  // into the dynamic shadow map. Only borrow their colour-pass indices.
  const view=map.world.sectorView;
  try{
    const zoomed=camera.fov<75.99||camera.zoom>1;
    for(const bot of bots){
      const g=bot.group;
      if(bot.alive&&g?.visible&&!bot.kit?.knivesActive&&hiddenByWall(map.renderWalls,camera.position,g.position,map.rebuilt?map.minY:undefined)){
        g.visible=false;hidden.push(g);
      }else if(g?.visible&&bot.visual?.drawBatches){
        activateBatches(bot.visual.drawBatches,hidden,shown);
        if(!zoomed)activateDetail(bot,camera.position,restore);
      }
    }
    // Read the actual cover state before grouping intact bus targets.
    // A target drawn by its neighbour still occludes actors behind it.
    view?.begin(camera.position,hidden,!zoomed);
    drawColour(renderer,scene,camera,map);
  }finally{
    // HUD, the secondary camera and all simulation queries keep the whole roster.
    view?.end();
    for(const item of restore)item.mesh.geometry=item.levels[0];
    restore.length=0;
    for(const g of shown)g.visible=false;
    shown.length=0;
    for(const g of hidden)g.visible=true;
    hidden.length=0;
  }
}
