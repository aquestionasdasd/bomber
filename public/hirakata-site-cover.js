// Gameplay cover added around the south entrance, outside A's planting points.
// The opaque body dimensions are also the map's collision dimensions.
export const HIRAKATA_A_COVER=Object.freeze([
 {id:'A_cover_west',x:-31,z:20.35,w:1.8,d:3.9,h:2.05,style:'cabinet'},
 {id:'A_cover_east',x:-17.6,z:21.2,w:1.65,d:3.4,h:2.05,style:'cabinet'},
 {id:'A_cover_south_west',x:-27.6,z:25.4,w:3.8,d:1.4,h:1.4,style:'planter'},
 {id:'A_cover_south_east',x:-20.5,z:24.4,w:3,d:1.4,h:1.4,style:'planter'},
].map(Object.freeze));

export function createHirakataSiteCover(T,finish){
 const geometry=new T.BoxGeometry(1,1,1),geometries=new Set([geometry]),materials=[],groups=new Map();let meshCount=0,disposed=false;
 const material=(name,color)=>{const m=new T.MeshStandardMaterial({name,color,roughness:.85});materials.push(m);return m;};
 const cabinet=material('steel','#4d6468'),panel=material('panel','#8faaa9'),stripe=material('turquoise','#56a69a');
 const concrete=material('panel','#a5a698'),soil=material('soil','#575c42'),green=material('leaf','#6f8056');
 try{for(const spec of HIRAKATA_A_COVER){
  const root=new T.Group();root.name=spec.id;root.position.set(spec.x,0,spec.z);
  function part(name,x,y,z,w,h,d,mat){
   // World-metre texture UVs differ per panel; keep the tiny box buffers local.
   const partGeometry=finish?geometry.clone():geometry;geometries.add(partGeometry);
   const mesh=new T.Mesh(partGeometry,mat);mesh.name=spec.id+' / '+name;
   mesh.position.set(x,y,z);mesh.scale.set(w,h,d);mesh.castShadow=true;mesh.receiveShadow=true;
   mesh.userData={solid:true,hirakataModule:spec.id,preserveGround:false};root.add(mesh);meshCount++;
  }
  part('body',0,spec.h/2,0,spec.w,spec.h,spec.d,spec.style==='cabinet'?cabinet:concrete);
  if(spec.style==='cabinet'){
   // Face details project at most 2mm; the visible body defines the solid wall.
   for(const side of [-1,1]){
    part('door '+side,side*(spec.w/2-.003),1.05,0,.008,1.55,spec.d-.28,panel);
    part('band '+side,side*(spec.w/2-.002),1.78,0,.008,.12,spec.d-.28,stripe);
   }
  }else{
   // Recessed planting bed: greenery never pretends to be tall solid cover.
   part('bed',0,spec.h-.003,0,spec.w-.22,.008,spec.d-.22,soil);
   part('planting',0,spec.h,0,spec.w-.4,.008,spec.d-.4,green);
  }
  root.updateMatrixWorld(true);if(finish)root.traverse(mesh=>finish.apply(mesh));
  groups.set(spec.id,root);
 }}catch(error){dispose();throw error;}
 function dispose(){if(disposed)return;disposed=true;for(const root of groups.values())root.removeFromParent();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();}
 return {groups,meshCount,dispose};
}
