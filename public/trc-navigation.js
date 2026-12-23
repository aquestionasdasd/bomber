import {createCollisionIndex,rampHeight} from './collision.js';
import {TRC_LADDERS} from './trc-layout.js';

// A layered graph: ground, tread tops, gallery floors and crouched ducts can
// occupy the same XZ. Only explicit ladder edges connect disjoint elevations.
export function createTrcNavigation(map,{ladders=TRC_LADDERS,maxNeighbourRise=.7,capture}={}){
 const bounds=map.bounds;
 // Build a reusable intact graph even on a late join. A bus only removes
 // obstacles, so these edges stay safe through breaks and round resets.
 const solids=map.destruction?[...new Set([...map.colliders,...map.destruction.damageable])]:map.colliders;
 let collision=createCollisionIndex(solids.filter(c=>c.kind!=='door'),8);
 const nodes=[],cells=new Map(),edges=[],cache=new Map(),connectorCells=new Map(),segments=new Map(),step=1,radius=map.rebuilt ? .48 : .4;
 let segmentRevision=-1,collapsed=false,scratch=null,segmentCursor=0;
 const segmentKeys=new Array(8192);
 const key=(x,z)=>`${x},${z}`;
 const left=Math.floor(bounds.minX),top=Math.floor(bounds.minZ),width=Math.ceil(bounds.maxX)-left,depth=Math.ceil(bounds.maxZ)-top;
 const groundCells=map.hasGroundCell?new Uint8Array(width*depth):null;
 // REBUILD uses large, level rectangular panels, also above and below
 // ground. Only skip a sample if the *entire* cell has the requested
 // support and there is room to stand throughout it, including the
 // actor radius. Seams, polygon edges and slopes keep the exact sampler.
 const flatFloors=new Map();
 if(map.rebuilt)for(const c of solids){
  if(c.kind==='surface'&&!c.polygon&&!c.movementRamp&&!flatFloors.has(c.height))
   flatFloors.set(c.height,new Uint8Array(width*depth));
 }
 function openFloor(x,z,y){
  const cells=flatFloors.get(y);if(!cells)return false;
  const ix=Math.floor(x)-left,iz=Math.floor(z)-top;
  if(ix<0||ix>=width||iz<0||iz>=depth)return false;
  const id=iz*width+ix;
  if(!cells[id]){
   const cx=ix+left,cz=iz+top;
   let covered=false;
   for(const c of collision.query(cx+.5,cz+.5,radius+.5)){
    if(c.disabled)continue;
    if(c.height>y&&(c.base||0)<y+1.7){covered=false;break;}
    if(c.kind==='surface'&&!c.polygon&&!c.movementRamp&&c.height===y&&
       c.minX<=cx&&c.maxX>=cx+1&&c.minZ<=cz&&c.maxZ>=cz+1)covered=true;
   }
   cells[id]=covered?1:2;
  }
  return cells[id]===1;
 }
 function openGround(x,z){
  const ix=Math.floor(x)-left,iz=Math.floor(z)-top;
  if(ix<0||ix>=width||iz<0||iz>=depth)return false;
  const id=iz*width+ix;
  if(!groundCells[id]){
   const cx=ix+left,cz=iz+top;
   // Query the whole square plus the actor radius. Any possible standing
   // obstacle means "unknown", never "blocked"; ducts keep their real height.
   const open=map.hasGroundCell(cx,cz)&&!collision.query(cx+.5,cz+.5,radius+.5).some(c=>!c.disabled&&c.height>0&&(c.base||0)<1.7);
   groundCells[id]=open?1:2;
  }
  return groundCells[id]===1;
 }
 function support(x,z,wanted=0){
  if(map.world.userData.bomberCollapsed)return 0;
  // The standable height nearest to `wanted`; the first listed wins a tie,
  // exactly as the previous filter + stable sort chose it, without the lists.
  let best=null,bestGap=Infinity;
  for(const y of map.walkHeights(x,z)){
   const gap=Math.abs(y-wanted);
   if(gap>=bestGap||collision.blocked(x,z,radius,y,map.ductAt(x,z,y)?1.15:1.7))continue;
   if(gap===0)return y;
   best=y;bestGap=gap;
  }
  return best;
 }
 function isWalkable(x,z,y=0){return Number.isFinite(x)&&Number.isFinite(z)&&Number.isFinite(y)&&x>=bounds.minX+radius&&x<=bounds.maxX-radius&&z>=bounds.minZ+radius&&z<=bounds.maxZ-radius&&(map.world.userData.bomberCollapsed?Math.abs(y)<.19:map.walkHeights(x,z).some(h=>Math.abs(h-y)<.19)&&!collision.blocked(x,z,radius,y,map.ductAt(x,z,y)?1.15:1.7));}
 function clearSegment(ax,az,bx,bz,ay=0,by=ay){
  const revision=map.collision.revision,state=!!map.world.userData.bomberCollapsed;
  if(revision!==segmentRevision||state!==collapsed){
   segments.clear();segmentCursor=0;segmentKeys.fill(undefined);groundCells?.fill(0);
   for(const cells of flatFloors.values())cells.fill(0);
   segmentRevision=revision;collapsed=state;
  }
  const k=[ax,az,bx,bz,ay,by].join(','),cached=segments.get(k);if(cached!==undefined)return cached;
  const result=traceSegment(ax,az,bx,bz,ay,by);
  // Exact FIFO eviction without restarting an iterator on every cache miss.
  if(segments.size===segmentKeys.length)segments.delete(segmentKeys[segmentCursor]);
  segmentKeys[segmentCursor]=k;segmentCursor=(segmentCursor+1)%segmentKeys.length;
  segments.set(k,result);return result;
 }
 function traceSegment(ax,az,bx,bz,ay,by){
  const length=Math.hypot(bx-ax,bz-az),n=Math.max(1,Math.ceil(length/.13));let y=ay;
  if(!isWalkable(ax,az,ay))return false;
  let px=ax,pz=az;
  for(let i=1;i<=n;i++){
   const f=i/n,x=ax+(bx-ax)*f,z=az+(bz-az)*f;
   if(!collapsed&&((y===0&&groundCells&&openGround(x,z))||(flatFloors.size&&openFloor(x,z,y)))){px=x;pz=z;continue;}
   const next=support(x,z,y);if(next===null)return false;
   // Actor movement first follows the slope, then steps onto a real landing.
   // Preserve the normal ledge limit everywhere outside that shared ramp.
   if(Math.abs(next-y)>.19&&!(map.ramps||[]).some(r=>{
    if([px,x].some(v=>v<r.minX||v>r.maxX)||[pz,z].some(v=>v<r.minZ||v>r.maxZ))return false;
    const before=rampHeight(r,px,pz),after=rampHeight(r,x,z);
    return Math.abs(y-before)<=.22&&Math.abs(next-after)<=.22&&Math.abs(next-y)<=.22+Math.abs(after-before)+1e-5;
   }))return false;
   y=next;px=x;pz=z;
  }
  return Math.abs(y-by)<.19;
 }
 // Same topology and tie order as the live builder. Only load an intact,
 // matching full-size export. Debris and doors still use the current collision index.
 const gateEdges=new Set();
 const baked=map.rebuilt&&maxNeighbourRise===.72&&ladders===map.ladders&&
  map.routeBake&&['minX','minZ','maxX','maxZ'].every(k=>bounds[k]===map.routeBake.bounds[k])?map.routeBake:null;
 let offsets,dest,weight,special;
 if(baked){
  for(const p of baked.nodes)nodes.push(p);
  ({offsets,dest,weight}=baked);
  special=new Map(baked.special);
  for(const [k,edge] of special)if(edge.gate)gateEdges.add(k);
 }else{
  for(let z=bounds.minZ+.5;z<bounds.maxZ;z+=step)for(let x=bounds.minX+.5;x<bounds.maxX;x+=step){const ids=[];for(const y of map.walkHeights(x,z)){if(!isWalkable(x,z,y))continue;const id=nodes.length;nodes.push({x,z,y,crouch:!!map.ductAt(x,z,y),id});edges.push([]);ids.push(id);}if(ids.length)cells.set(key(x,z),ids);}
  function connect(a,b,extra={}){const p=nodes[a],q=nodes[b];const cost=Math.hypot(p.x-q.x,p.z-q.z,p.y-q.y)*(p.crouch||q.crouch?3:1)+ (extra.ladder?4:0);edges[a].push({id:b,cost,...extra});edges[b].push({id:a,cost,...extra});}
  for(const p of nodes)for(const [dx,dz]of [[1,0],[0,1],[1,1],[-1,1]])for(const id of cells.get(key(p.x+dx,p.z+dz))||[]){const q=nodes[id];if(Math.abs(q.y-p.y)<=maxNeighbourRise&&clearSegment(p.x,p.z,q.x,q.z,p.y,q.y))connect(p.id,id);}
  // Exact endpoints preserve narrow hatches which do not fall on the grid.
  for(const l of ladders){const bottom={x:l.x,z:l.z,y:0},top={...l.exit};const ids=[];for(const p of [bottom,top]){const id=nodes.length;nodes.push({...p,id,crouch:true});edges.push([]);for(const q of nodes.slice(0,id))if(Math.hypot(p.x-q.x,p.z-q.z)<1.8&&Math.abs(p.y-q.y)<.19&&clearSegment(p.x,p.z,q.x,q.z,p.y,q.y))connect(id,q.id);ids.push(id);}connect(ids[0],ids[1],{ladder:l.id});}
  // A deliberate one-way heaven drop cannot create a reverse wall-climbing edge.
  for(const drop of map.drops||[]){const ids=[];for(const p of [drop.from,drop.to]){const id=nodes.length;nodes.push({...p,id,crouch:false});edges.push([]);for(const q of nodes.slice(0,id))if(Math.hypot(p.x-q.x,p.z-q.z)<1.8&&Math.abs(p.y-q.y)<.19&&clearSegment(p.x,p.z,q.x,q.z,p.y,q.y))connect(id,q.id);ids.push(id);}edges[ids[0]].push({id:ids[1],cost:Math.hypot(drop.from.x-drop.to.x,drop.from.y-drop.to.y,drop.from.z-drop.to.z),drop:drop.id});}
  for(const gate of map.gates||[]){
   const nodeAt=p=>cells.get(key(p.x,p.z))?.find(id=>Math.abs(nodes[id].y-p.y)<.01);
   const start=nodeAt(gate.entry),end=nodeAt(gate.exit);
   if(start!==undefined&&end!==undefined)edges[start].push({id:end,cost:1,gate:gate.id});
  }
  // Consecutive searches visit thousands of the same edges. Pack them once
  // in their original neighbour order; special traversals keep their metadata.
  offsets=new Int32Array(nodes.length+1);
  for(let i=0;i<nodes.length;i++)offsets[i+1]=offsets[i]+edges[i].length;
  dest=new Int32Array(offsets[nodes.length]);weight=new Float64Array(dest.length);special=new Map();
  for(let i=0;i<nodes.length;i++)for(let j=0;j<edges[i].length;j++){
   const e=edges[i][j],k=offsets[i]+j;dest[k]=e.id;weight[k]=e.cost;
   if(e.ladder||e.drop)special.set(k,e.ladder?{ladder:e.ladder}:{drop:e.drop});
    if(e.gate){gateEdges.add(k);special.set(k,{gate:e.gate});}
  }
  capture?.({nodes,offsets:[...offsets],dest:[...dest],weight:[...weight],special:[...special],bounds});
 }
 // Check endpoints, connectors and direct shortcuts against live debris state.
 if(map.destruction){collision=map.collision;segmentRevision=-1;}
 const estimates=new Map();
 function nearest(x,z,y=0){if(![x,z,y].every(Number.isFinite))return null;if(map.world.userData.bomberCollapsed)return {x:Math.max(bounds.minX+radius,Math.min(bounds.maxX-radius,x)),z:Math.max(bounds.minZ+radius,Math.min(bounds.maxZ-radius,z)),y:0};if(isWalkable(x,z,y))return {x,z,y};
  let best=null,d=Infinity;
  function scan(list){
   for(const p of list){
    const cost=(p.x-x)**2+(p.z-z)**2+16*(p.y-y)**2;
    if(cost<d||cost===d&&best&&p.id<best.id){d=cost;best=p;}
   }
  }
  const cx=Math.floor(x/4),cz=Math.floor(z/4);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   const list=connectorCells.get(key(cx+i,cz+j));if(list)scan(list);
  }
  // Points outside these nine cells are at least four metres away.
  if(d>=16)scan(nodes);
  return best?{x:best.x,z:best.z,y:best.y}:null;}
 // A connector can only be within 4 m. Include exact ladder endpoints in the
 // same buckets; preserve the old lowest-id tie instead of scanning the map.
 for(const p of nodes){const k=key(Math.floor(p.x/4),Math.floor(p.z/4));if(!connectorCells.has(k))connectorCells.set(k,[]);connectorCells.get(k).push(p);}
 // The answer is the reachable node with the smallest cost, lowest id on a
 // tie. Testing candidates in that order stops at the first walkable segment
 // instead of tracing one toward every node of the nine surrounding cells.
 const connectorOrder=(a,b)=>a.c-b.c||a.id-b.id;
 function connector(p,incoming=false){const found=[];const cx=Math.floor(p.x/4),cz=Math.floor(p.z/4);for(let z=cz-1;z<=cz+1;z++)for(let x=cx-1;x<=cx+1;x++)for(const q of connectorCells.get(key(x,z))||[]){const c=Math.hypot(p.x-q.x,p.z-q.z)+Math.abs(p.y-q.y)*4;if(c<=4)found.push({c,id:q.id,q});}
  found.sort(connectorOrder);for(const {q} of found){const a=incoming?q:p,b=incoming?p:q;if(clearSegment(a.x,a.z,b.x,b.z,a.y,b.y))return q.id;}return -1;}
 // Scoring and movement often ask for the exact same opening routes.
 // Remember the final, smoothed points as well as the grid path. Never
 // hand cached arrays/points to callers (advance shifts the first point).
 const complete=new Map();
 const openings=baked?new Map(baked.openings):null;
 const intactRevision=map.collision.revision;
 const pristine=!map.destruction||[...map.destruction.damageable].every(c=>map.colliders.includes(c)&&!c.disabled);
 let completeRevision=-1,completeCollapsed=false;
 function path(ax,az,bx,bz,ay=0,by=0,useGates=false){
  if(!map.rebuilt)return solve(ax,az,bx,bz,ay,by,useGates);
  const revision=map.collision.revision,state=!!map.world.userData.bomberCollapsed;
  if(revision!==completeRevision||state!==completeCollapsed){
   complete.clear();completeRevision=revision;completeCollapsed=state;
  }
  const id=[ax,az,ay,bx,bz,by,useGates&&gateEdges.size?1:0].join(',');
  const saved=complete.get(id)||(pristine&&!state&&revision===intactRevision&&openings?.get(id));
  if(saved)return saved.map(p=>({...p}));
  const result=solve(ax,az,bx,bz,ay,by,useGates);
  if(result.length>1){
   if(complete.size>=128)complete.delete(complete.keys().next().value);
   complete.set(id,result.map(p=>({...p})));
  }
  return result;
 }
 function known(ax,az,bx,bz,ay,by,useGates){
  const id=[ax,az,ay,bx,bz,by,useGates&&gateEdges.size?1:0].join(',');
  const revision=map.collision.revision;
  if(revision===completeRevision&&!!map.world.userData.bomberCollapsed===completeCollapsed&&complete.has(id))return true;
  return pristine&&!map.world.userData.bomberCollapsed&&revision===intactRevision&&openings?.has(id);
 }
 function solve(ax,az,bx,bz,ay,by,useGates){
  const a=nearest(ax,az,ay),b=nearest(bx,bz,by);if(!a||!b)return [];
  if(clearSegment(a.x,a.z,b.x,b.z,a.y,b.y))return [{...b,crouch:!!map.ductAt(b.x,b.z,b.y)}];
  const start=connector(a),finish=connector(b,true);if(start<0||finish<0)return [];
  const gated=useGates&&gateEdges.size>0&&!map.world.userData.bomberCollapsed;
  const ck=start+':'+finish+(gated?':g':'');let route=cache.get(ck);
  if(!route){
   // One search runs at a time: reuse the per-node tables instead of
   // allocating five node-sized arrays for every uncached route.
   const n=nodes.length;
   scratch??={cost:new Float64Array(n),score:new Float64Array(n),parent:new Int32Array(n),via:new Int32Array(n),order:new Int32Array(n),heap:new Int32Array(n),slot:new Int32Array(n)};
   const {cost,score,parent,via,order,heap,slot}=scratch;cost.fill(Infinity);slot.fill(-1);let size=0,serial=0;cost[start]=0;
   // Cache only geometric distances, never path costs. Use the exact target
   // coordinates (not the snapped finish) to preserve A*'s tie decisions.
   const targetKey=[b.x,b.z,b.y].join(',');let h=estimates.get(targetKey);
   if(!h){h=new Float64Array(n);if(estimates.size>=16)estimates.delete(estimates.keys().next().value);estimates.set(targetKey,h);}
   const before=(a,b)=>score[a]<score[b]||score[a]===score[b]&&order[a]<order[b];
   function push(id){
    let i=slot[id];if(i<0){order[id]=serial++;i=size++;}
    score[id]=cost[id]+(gated?0:(h[id]||=Math.hypot(nodes[id].x-b.x,nodes[id].z-b.z,nodes[id].y-b.y)));
    while(i){const p=(i-1)>>1,other=heap[p];if(!before(id,other))break;heap[i]=other;slot[other]=i;i=p;}
    heap[i]=id;slot[id]=i;
   }
   function pop(){
    const first=heap[0],last=heap[--size];slot[first]=-2;
    if(size){let i=0;while(i*2+1<size){let c=i*2+1;if(c+1<size&&before(heap[c+1],heap[c]))c++;
     const other=heap[c];if(!before(other,last))break;heap[i]=other;slot[other]=i;i=c;}heap[i]=last;slot[last]=i;}
    return first;
   }
   push(start);
   while(size){const at=pop();if(at===finish)break;
    for(let k=offsets[at];k<offsets[at+1];k++){if(!gated&&gateEdges.size&&gateEdges.has(k))continue;const id=dest[k],c=cost[at]+weight[k];
     if(slot[id]!==-2&&c<cost[id]){cost[id]=c;parent[id]=at;via[id]=k;push(id);}}
   }
   if(!Number.isFinite(cost[finish]))return [];
   route=[];for(let n=finish;n!==start;n=parent[n])route.push({...nodes[n],...special.get(via[n])});route.reverse();cache.set(ck,route);if(cache.size>256)cache.delete(cache.keys().next().value);
  }
  // Pull only across verified walkable segments. Exponential lookahead avoids
  // resampling the same long corridor from its start for every 1 m graph node.
  // Never skip a ladder or cross a crouch/standing transition.
  const points=[...route,b],out=[];let anchor=a;
  // The graph starts at a connected node, not necessarily at the actor. At
  // a wall corner the actor may be able to reach only that node, not its successor.
  const first=points[0],entry=nodes[start];
  if((a.x!==entry.x||a.z!==entry.z||a.y!==entry.y)&&(first.ladder||first.drop||first.gate||!clearSegment(a.x,a.z,first.x,first.z,a.y,first.y)))points.unshift(entry);
  for(let i=0;i<points.length;){
   let limit=i;if(!points[i].ladder&&!points[i].drop&&!points[i].gate)while(limit+1<points.length&&!points[limit+1].ladder&&!points[limit+1].drop&&!points[limit+1].gate&&points[limit+1].crouch===points[i].crouch)limit++;
   const clear=id=>clearSegment(anchor.x,anchor.z,points[id].x,points[id].z,anchor.y,points[id].y);
   let j=i,blocked=limit+1,stride=1;
   while(j<limit){const next=Math.min(limit,i+stride);if(!clear(next)){blocked=next;break;}j=next;stride*=2;}
   // Every chosen shortcut is checked; visibility need not be monotonic around
   // a bend. A failed probe only bounds this shortcut, never makes it passable.
   let low=j+1,high=blocked-1;while(low<=high){const mid=(low+high)>>1;if(clear(mid)){j=mid;low=mid+1;}else high=mid-1;}
   anchor=points[j];out.push({...anchor});i=j+1;
  }
  return out;
 }
 if(baked)return {path,known,nearest,isWalkable,clearSegment,layered:true,nodeCount:nodes.length};
 return {path,nearest,isWalkable,clearSegment,layered:true,nodeCount:nodes.length};
}
