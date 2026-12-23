import {rampHeight} from './collision.js';

// Shared with the path worker. Keep landing tolerance and floor order identical.
export function walkSurface(world,collision,ducts){
 return {
   ductAt(x,z,y){return !world.userData.bomberCollapsed&&ducts.some(([a,b,c,d,f])=>x>=a-.35&&x<=c+.35&&z>=b-.48&&z<=d+.48&&Math.abs(f-y)<.3);},
   walkHeights(x,z){
     if(world.userData.bomberCollapsed)return [0];
     const ys=[];
     for(const c of collision.query(x,z,0)){
       if(c.kind!=='surface'&&!c.movementRamp||!collision.overlaps(c,x,z,0))continue;
       const y=c.movementRamp?rampHeight(c.movementRamp,x,z):c.height;
       if(!ys.includes(y))ys.push(y);
       if(c.movementRamp){
         const top=c.movementRamp.base+c.movementRamp.height;
         if(top-y<=.22&&!ys.includes(top))ys.push(top);
       }
     }
     return ys;
   }
 };
}
