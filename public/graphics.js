// The match and exporters can run without a GPU. Only the browser entry installs a renderer.
export const graphics={T:null,renderer:null,economy:false,lowLatency:false,backend:'WebGL2 / classic'};

// A forced WebGL backend still uses the same node materials and TSL shaders.
// A requested backend takes precedence over the desktop browser presets.
export function renderProfile(userAgent,params){
  const quality=params.get('quality'),requested=params.get('renderer');
  const edge=/Edg\//.test(userAgent);
  const chrome=/Chrome\//.test(userAgent)&&!/Android|Mobile|Edg\/|OPR\//.test(userAgent);
  const hint=params.get('lowLatencyCanvas');
  const quick=quality==='fast'||(quality!=='high'&&(edge||chrome&&!requested));
  const backend=requested||(quick||hint==='1'?'webgl2':'auto');
  const lowLatency=backend==='webgl2'&&(hint==='1'||hint!=='0'&&quick&&chrome);
  return {backend,economy:quick,lowLatency};
}

export function aimContext(canvas,antialias){
  try{
    return canvas.getContext('webgl2',{alpha:false,antialias,depth:true,stencil:false,
      powerPreference:'high-performance',preserveDrawingBuffer:false,desynchronized:true})||undefined;
  }catch{return undefined;}
}

export function nodeCopy(source){
  const T=graphics.T;
  if(!T)return source;
  const ctor=source.isMeshStandardMaterial?T.MeshStandardNodeMaterial:T.MeshBasicNodeMaterial;
  const target=new ctor();
  for(const k of Object.keys(source)){
    if(!(k in target)||k.startsWith('is')||k.startsWith('_')||['uuid','id','type','version'].includes(k))continue;
    const v=source[k];
    if(v?.isColor||v?.isVector2)target[k]=v.clone();
    else if(typeof v!=='function')target[k]=v;
  }
  target.alphaTest=source.alphaTest;
  return target;
}

// A single pass in scene-linear space. Soft thresholds leave gradients within each
// band, especially on a dark backdrop where hard quantization would hide players.
export function studioSurface(source,club=false){
  if(!graphics.T)return source;
  const m=nodeCopy(source);
  const {output,vec3,vec4,mix,dot,smoothstep,normalView,positionViewDirection}=graphics.T.TSL;
  const c=output.rgb, l=dot(c,vec3(.2126,.7152,.0722));
  const lift=smoothstep(.018,.16,l), sheen=smoothstep(.25,.78,l);
  const edge=dot(normalView,positionViewDirection).abs().oneMinus().pow(4);
  const cool=club?vec3(.92,.96,1.17):vec3(.86,.97,1.08);
  const warm=club?vec3(1.13,1.015,1.05):vec3(1.09,1.045,.98);
  const pigment=mix(vec3(l),c,1.08).max(0);
  const lit=pigment.mul(mix(cool,warm,lift)).mul(sheen.mul(.095).add(.985));
  m.outputNode=vec4(lit.add(vec3(.036,.06,.08).mul(edge).mul(lift)).add(vec3(.002,.003,.005)),output.a);
  return m;
}

export function enemySurface(source){
  if(!graphics.T)return source.clone();
  const m=nodeCopy(source);
  const {output,vec3,vec4,mix,dot,smoothstep,normalView,positionViewDirection}=graphics.T.TSL;
  const rim=smoothstep(.18,.72,dot(normalView,positionViewDirection).abs().oneMinus());
  m.outputNode=vec4(mix(output.rgb,vec3(1.6,.003,.002),rim.mul(.98)),output.a);
  return m;
}

export function particleSurface(base,channel,feather=false,profile=''){
  if(!graphics.T)return base;
  const m=nodeCopy(base);
  const {materialOpacity,attribute,uv,vec4,vec3,mix,smoothstep,output}=graphics.T.TSL;
  let a=materialOpacity.mul(attribute(channel,'float'));
  if(feather)a=a.mul(attribute('fxFeather','float'));
  const p=uv().sub(.5).abs().mul(2),r=p.length();
  let white;
  if(profile==='halo'){
    const soft=r.mul(r).mul(-6).exp();
    a=a.mul(soft).mul(smoothstep(.65,1,r).oneMinus());
    white=r.mul(r).mul(-65).exp().mul(.75);
  }else if(profile==='ring'){
    a=a.mul(smoothstep(.76,.9,r)).mul(smoothstep(.94,1,r).oneMinus());
    const edge=r.sub(.925).mul(70);
    white=edge.mul(edge).negate().exp().mul(.55);
  }else if(profile==='trail'){
    const edge=uv().x.mul(Math.PI).sin().max(0);
    a=a.mul(edge.pow(2));white=edge.pow(12).mul(.45);
  }else if(profile==='motif')white=smoothstep(.18,.86,r.mul(.5)).oneMinus().mul(.38);
  else if(profile){
    const core=p.x.oneMinus().max(0);
    a=a.mul(core.pow(1.6)).mul(smoothstep(.25,1,p.y).oneMinus());
    white=core.pow(8).mul(.55);
  }
  if(white)m.outputNode=vec4(mix(output.rgb,vec3(1),white),output.a);
  m.opacityNode=a;
  return m;
}

export function daylightSurface(T,noise,sun){
  const m=new T.MeshBasicNodeMaterial({side:T.BackSide,depthWrite:false,toneMapped:false,fog:false});
  const {cameraProjectionMatrix,cameraViewMatrix,vec4,vec3,positionGeometry,varying,
    smoothstep,mix,dot,texture}=T.TSL;
  m.vertexNode=cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(positionGeometry,0))).xyww;
  const d=varying(positionGeometry).normalize(),alt=d.y.max(0);
  const st=d.xz.div(alt.add(.09)).mul(.044);
  const n=texture(noise,st).r.mul(.61).add(texture(noise,st.mul(2.17)).r.mul(.27))
    .add(texture(noise,st.mul(4.1)).r.mul(.12));
  const cloud=smoothstep(.49,.72,n).mul(smoothstep(.02,.24,alt));
  const sky=mix(vec3(.91,.87,.78),vec3(.115,.405,.83),smoothstep(-.04,.74,alt));
  const light=dot(d,vec3(sun.position.clone().normalize())).max(0);
  m.colorNode=mix(sky,vec3(1.12,1.08,1),cloud.mul(.83)).add(vec3(1,.78,.44).mul(light.pow(26).mul(.48).add(light.pow(800))));
  return m;
}

export function waveformSurface(T){
  const m=new T.MeshBasicNodeMaterial({toneMapped:false});
  const {uv,uniform,vec3,mix,smoothstep,step}=T.TSL;
  const time=uniform(0),x=uv().x.mul(32),t=time.mul(.46);
  const level=x.floor().mul(.28).add(t).sin().mul(x.floor().mul(.12).sub(t.mul(.56)).cos()).abs().mul(.47).add(.16);
  const bar=smoothstep(level,level.add(.025),uv().y.sub(.5).abs().mul(2)).oneMinus().mul(step(.13,x.fract()));
  const col=mix(vec3(.57,.36,.85),vec3(.99,.61,.39),uv().x);
  m.colorNode=mix(vec3(.072,.070,.119),col,bar.mul(.85));
  m.uniforms={time};
  return m;
}

export function plumeSurface(T,geometry,count,map,fire){
  const {attribute,texture,uv,positionGeometry,vec2,vec4,uniform,cameraProjectionMatrix,modelViewMatrix}=T.TSL;
  const m=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,toneMapped:false});
  const uAge=uniform(0);
  m.uniforms={uAge};
  for(const [key,n]of [['aCenter',3],['aSize',2]])geometry.setAttribute(key,
    new T.InstancedBufferAttribute(new Float32Array(count*n),n).setUsage(T.DynamicDrawUsage));
  const a=attribute('aAngle','float'),size=attribute('aSize','vec2');
  const q=positionGeometry.xy;
  const v=vec2(q.x.mul(a.cos()).add(q.y.mul(a.sin())),q.y.mul(a.cos()).sub(q.x.mul(a.sin()))).mul(size);
  m.vertexNode=cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(attribute('aCenter','vec3'),1)).add(vec4(v,0,0)));
  const tex=texture(map,uv());
  const tint=attribute('aTint','vec3'),alpha=tex.a.mul(attribute('aOpacity','float'));
  if(fire){
    const curl=uv().y.mul(18).sub(uAge.mul(2)).add(a).sin().mul(2);
    const fold=uv().x.add(uv().y).mul(25).add(curl).sin().mul(.18).add(.82);
    m.colorNode=tint.mul(tex.rgb).mul(T.TSL.vec3(1,fold,fold.mul(fold)));
    m.opacityNode=alpha.mul(fold.mul(.12).add(.88));
  }else{
    m.colorNode=tint.mul(tex.rgb);m.opacityNode=alpha;
  }
  m.alphaTest=.004;
  return m;
}

// Use one shared graph per finish, even when a station module appears in
// multiple destructible groups. Transparent glazing retains its native path.
export function finishStation(world){
  const cache=new Map();
  world.traverse(o=>{
    const source=o.material;
    if(!o.isMesh||!source?.isMeshStandardMaterial||source.isNodeMaterial||
       source.transparent||source.isMeshPhysicalMaterial||o.userData.bus)return;
    if(!cache.has(source))cache.set(source,studioSurface(source));
    o.material=cache.get(source);
  });
}

// Budget the 3D canvas independently of the DOM crosshair, HUD and mouse input.
// Only sustained pressure changes resolution. Ignore tab switches and the first
// few frames after allocating a new drawing buffer.
export function createResolutionBudget(apply){
  let level=0,base=1,count=0,slow=0,fast=0,cooldown=0,stable=0;
  function commit(){
    count=slow=fast=stable=0;
    cooldown=60;
    apply(base*[1,.88,.76][level]);
  }
  return {
    resize(w,h,dpr){
      base=Math.min(dpr,1,Math.sqrt(2073600/Math.max(1,w*h)));
      level=0;
      commit();
    },
    sample(dt,queued=false){
      if(!Number.isFinite(dt)||dt<=0||dt>.15){cooldown=60;count=slow=fast=stable=0;return;}
      if(cooldown>0){cooldown--;return;}
      if(dt>.022||queued)slow++;
      if(dt<.0178&&!queued)fast++;
      if(++count<90)return;
      if(slow>=32&&level<2){level++;commit();return;}
      stable=fast>=85?stable+1:0;
      if(stable>=4&&level>0){level--;commit();return;}
      count=slow=fast=0;
    }
  };
}
