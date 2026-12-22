import {graphics,studioSurface} from './graphics.js';
import campus from './studio/campus.js';
import womb from './studio/womb.js';
import trc from './studio/trc.js';
import hashimoto from './studio/hashimoto.js';
import hirakata from './studio/hirakata.js';

export const editions={womb,trc,hashimoto,hirakata};

// The format is local to stage-studio.py. Positions at 1/256 m, normalized
// normals, sqrt-encoded linear albedo and a light mask. One draw per collection.
function unpack(T,zone){
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(zone.mesh):Uint8Array.from(atob(zone.mesh),c=>c.charCodeAt(0)),b=new DataView(bytes.buffer);
  const n=zone.count,pos=new Float32Array(n*3),normal=new Int8Array(n*3),rgb=new Float32Array(n*3),mask=new Float32Array(n);
  for(let i=0;i<n;i++){
    const off=i*13;
    mask[i]=bytes[off+12];
    for(let j=0;j<3;j++){
      pos[i*3+j]=b.getInt16(off+2*j,true)/256;
      normal[i*3+j]=b.getInt8(off+6+j);
      rgb[i*3+j]=(bytes[off+9+j]/255)**2;
    }
  }
  const g=new T.BufferGeometry();
  g.setIndex(new T.BufferAttribute(new Uint16Array(bytes.buffer.slice(n*13)),1));
  g.setAttribute('position',new T.BufferAttribute(pos,3));
  g.setAttribute('normal',new T.BufferAttribute(normal,3,true));
  g.setAttribute('color',new T.BufferAttribute(rgb,3));
  g.setAttribute('luminous',new T.BufferAttribute(mask,1));
  g.computeBoundingSphere();
  return g;
}

export function installStudio(T,id,arena,{groups,add}={}){
  const edition=editions[id],club=id==='womb';
  const mat=studioSurface(new T.MeshStandardMaterial({vertexColors:true,roughness:.66,metalness:.11,side:T.DoubleSide}),club);
  if(graphics.T){
    const {attribute,normalWorld,dot,vec3,smoothstep}=T.TSL;
    const albedo=attribute('color','vec3'),neon=attribute('luminous','float');
    // Broad reflected light painted across the radius of powder-coated
    // panels. The lower band stays readable even under the station canopies.
    const sky=dot(normalWorld,vec3(.53,.49,.69)).mul(.5).add(.5).clamp();
    const wash=sky.mul(club?.115:.22).add(club?.18:.15);
    const glint=smoothstep(.8,.99,sky).mul(neon.oneMinus());
    mat.emissiveNode=albedo.mul(neon.mul(1.66).add(wash)).add(vec3(.014,.023,.031).mul(glint));
  }
  for(const zone of edition.zones){
    const mesh=new T.Mesh(unpack(T,zone),mat);
    mesh.name='Studio / '+zone.name;
    mesh.userData.studio=true;
    mesh.castShadow=id!=='trc'&&!club;
    mesh.receiveShadow=!club;
    mesh.matrixAutoUpdate=false;
    const host=groups?groups.get(zone.owner):arena.world;
    if(!host)throw Error('Missing stage owner '+zone.owner);
    host.add(mesh);
    for(const [name,base,height,polygon] of zone.spans){
      const xs=polygon.map(v=>v[0]),zs=polygon.map(v=>v[1]);
      const c={id:'studio-'+name,kind:'cover',base,height,polygon,studio:true,
        minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};
      if(add)add(c,zone.owner);
      else{
        arena.colliders.push(c);
        arena.mapShapes.push({polygon,kind:'cover',color:'#84a5a4',base,height,...(club?{floor:Math.round(base/3.6)+1}:{})});
      }
    }
  }
  if(id==='trc'){
    // Beyond the map bounds. Draw after opaque scenery, with depth rejection
    // inside the halls. Never add these distant silhouettes to bullet queries.
    const finish=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
    for(const zone of campus.zones){
      const g=unpack(T,zone),a=g.attributes;
      for(let i=0;i<a.position.count;i++){
        const light=.72+.23*Math.abs(a.normal.getX(i))+.15*Math.min(1,a.position.getY(i)/24);
        for(let k=0;k<3;k++)a.color.array[i*3+k]*=light;
      }
      const backdrop=new T.Mesh(g,finish);
      backdrop.renderOrder=80;backdrop.matrixAutoUpdate=false;
      backdrop.name='Waterfront / '+zone.name;backdrop.raycast=()=>{};
      arena.world.add(backdrop);
    }
  }
  arena.collision?.invalidate();
}

export function relight(lights,studio,club){
  if(!studio)return lights;
  return lights.map(l=>{
    const [x,y,z]=l.position;
    const hall=club?y>10&&z>-7&&z<8&&Math.abs(x)<7:z< -10&&Math.abs(x)>14;
    return {...l,energy:l.energy*(hall?.8:.96)};
  }).concat(studio.lights);
}
