import {createCollisionIndex} from './collision.js';
import {walkSurface} from './walk-surface.js';
import {createTrcNavigation} from './trc-navigation.js';

let nav;
self.onmessage=({data})=>{
 if(data.map){
  const m=data.map,world={userData:{}},collision=createCollisionIndex(m.colliders,5);
  const map={...m,rebuilt:true,world,collision,...walkSurface(world,collision,m.ducts)};
  if(m.breakable)map.destruction={damageable:new Set()};
  nav=createTrcNavigation(map,{maxNeighbourRise:.72,ladders:m.ladders});
  self.postMessage({ready:true});
 }else{
  self.postMessage({token:data.token,points:nav.path(...data.args)});
 }
};
