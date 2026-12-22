import { graphics, daylightSurface } from './graphics.js';
// Infinite background, drawn after opaque geometry. The depth test rejects
// covered pixels. One shared noise tile keeps the cloud field fixed in world
// space as the player turns, without a panorama download or a frame timer.
export function createDaylightSky(T,sun){
  const bytes=new Uint8Array(128*128);
  let seed=12371;
  for(let i=0;i<bytes.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    bytes[i]=seed>>>24;
  }
  const noise=new T.DataTexture(bytes,128,128,T.RedFormat);
  noise.wrapS=noise.wrapT=T.RepeatWrapping;
  noise.minFilter=T.LinearMipmapLinearFilter;
  noise.magFilter=T.LinearFilter;
  noise.generateMipmaps=true;
  noise.needsUpdate=true;
  const material=graphics.T?daylightSurface(T,noise,sun):new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,toneMapped:false,
    uniforms:{grain:{value:noise},sunDir:{value:sun.position.clone().normalize()}},
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }`,
    fragmentShader:`
      uniform sampler2D grain;
      uniform vec3 sunDir;
      varying vec3 direction;
      void main(){
        vec3 d=normalize(direction);
        float alt=max(0.,d.y);
        float glare=max(0.,dot(sunDir,d));
        vec3 sky=mix(vec3(.81,.87,.88),vec3(.053,.25,.54),smoothstep(-.13,.86,sqrt(alt)));
        vec2 p=d.xz/(alt+.07)*vec2(.037,.062);
        float n=texture2D(grain,p).r*.54+texture2D(grain,p*2.12).r*.26
               +texture2D(grain,p*4.32).r*.14+texture2D(grain,p*8.8).r*.06;
        float cloud=smoothstep(.52,.76,n)*smoothstep(.01,.22,alt);
        sky=mix(sky,vec3(.99,.96,.90),cloud*.72);
        sky+=vec3(1.,.81,.48)*(.28*pow(glare,12.)+.6*pow(glare,256.)+smoothstep(.9997,.99986,glare));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  });
  const dome=new T.Mesh(new T.BoxGeometry(2,2,2),material);
  dome.frustumCulled=false;
  dome.renderOrder=10000;
  dome.name='Daylight sky';
  dome.raycast=()=>{};
  return dome;
}
