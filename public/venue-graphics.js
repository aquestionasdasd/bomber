import { graphics, waveformSurface } from './graphics.js';
import {WOMB_STAIRS,WOMB_CORES} from './womb-layout.js';

// Printed artwork and surface inlays. One atlas per venue. All coordinates
// passed by the art direction below use the map plan's north-west origin.
// Flush finishes do not participate in collision, picking, or shadow casting.
function printShop(T,world,originX,originZ,size){
 const sheet=document.createElement('canvas');sheet.width=sheet.height=size;
 const scale=sheet.width/2048;
 const pen=sheet.getContext('2d'),positions=[],uvs=[];let used=0;
 function ink(aspect,draw){
  if(used>=32)throw Error('venue print atlas full');
  const slot=used++,x=slot%4*512+4,y=Math.floor(slot/4)*256+4,w=504,h=248;
  pen.save();pen.scale(scale,scale);pen.beginPath();pen.rect(x,y,w,h);pen.clip();pen.translate(x,y);
  pen.scale(w/480,h/(480/aspect));draw(pen,480,480/aspect);pen.restore();
  return [(x+.5)/2048,1-(y+h-.5)/2048,(x+w-.5)/2048,1-(y+.5)/2048];
 }
 function face(tile,a,b,c,d){
  for(const p of [a,b,c,a,c,d])positions.push(p[0]-originX,p[1],p[2]-originZ);
  const [u,v,U,V]=tile;uvs.push(u,v,U,v,U,V,u,v,U,V,u,V);
 }
 function wall(tile,x,y,z,w,h,angle=0){
  const dx=Math.cos(angle)*w/2,dz=-Math.sin(angle)*w/2,lo=y-h/2,hi=y+h/2;
  face(tile,[x-dx,lo,z-dz],[x+dx,lo,z+dz],[x+dx,hi,z+dz],[x-dx,hi,z-dz]);
 }
 function floor(tile,x,y,z,w,d,ceiling=false){
  const side=(ceiling?-1:1)*d/2;
  face(tile,[x-w/2,y,z+side],[x+w/2,y,z+side],[x+w/2,y,z-side],[x-w/2,y,z-side]);
 }
 function finish(){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));g.computeBoundingSphere();
  const map=new T.CanvasTexture(sheet);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({map,alphaTest:.08,toneMapped:false}));
  mesh.name='Venue / screen prints and inlays';mesh.raycast=()=>{};world.add(mesh);
 }
 return {ink,wall,floor,face,finish};
}

function rect(c,color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
function type(c,words,x,y,size,color,width=440){
 c.font='bold '+size+'px "Yu Gothic", "Segoe UI", sans-serif';c.fillStyle=color;c.fillText(words,x,y,width);
}
function line(c,points,color,width){
 c.beginPath();c.moveTo(...points[0]);for(const p of points.slice(1))c.lineTo(...p);
 c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function disc(c,x,y,r,color){
 c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
}
// A two-colour risograph sun. Each ridge uses the same deterministic curve
// at every resolution, including the smaller atlas used by the club.
function horizon(c,w,h,day){
 const base=day?'#113e48':'#16183c',sun=day?'#ffc769':'#ff827f';
 rect(c,base,0,0,w,h);
 const x=w*.72,y=h*.49;
 for(let i=8;i>=1;i--)disc(c,x,y,h*(.28+i*.036),day?'rgba(243,125,64,.055)':'rgba(215,93,198,.07)');
 disc(c,x,y,h*.294,sun);
 for(let i=0;i<10;i++)rect(c,base,x-h*.3,y+i*h*.032,h*.6,.6+i*.31);
 for(let j=0;j<12;j++){
  const p=[];
  for(let u=0;u<=w;u+=4)p.push([u,h*(.67+j*.035+.07*Math.sin(u/31+j*.12)+.05*Math.cos(u/19-j*.29))]);
  line(c,p,base,8);line(c,p,day?'#6eddbd':j%3?'#5c69dd':'#86deff',1.8);
 }
}
// A small catalog with four different illustration processes: folded paper,
// vinyl grooves, a stepped horizon and a modular print. No external artwork.
const releases=[
 ['AFTER HOURS','#252b49','#f29271'],['水の記憶','#153c47','#8bdac8'],
 ['SOFT SIGNAL','#494275','#e2b9fd'],['POLAR GRID','#243748','#eff586'],
 ['夜行線','#492935','#fc9caa'],['SLOW ORBIT','#27374a','#f4cdaa'],
 ['CITY DRIFT','#194944','#e2efb2'],['MONO TYPE','#555366','#ffdf99'],
 ['LOW TIDE','#304e6b','#a9dbff'],['逆光','#713e39','#ffda8e'],
 ['FOLD / FIELD','#354d50','#ffb589'],['BLUE ROOM','#243052','#a8bbfe']
];
function jacket(c,w,h,n){
 const [title,paper,ink]=releases[n],unit=w/480;
 c.save();c.scale(unit,h/480);rect(c,paper,0,0,480,480);
 if(n%4===0){
  for(let i=0;i<12;i++)line(c,[[15,322-i*7],[125+i*6,78],[239,259-i*5],[337+i*5,58],[480,187-i*5]],ink,i%3===0?6:2);
 }else if(n%4===1){
  for(let i=0;i<18;i++){c.beginPath();c.arc(267,198,18+i*8,.22+n*.07,Math.PI*1.96);c.lineWidth=i%4===0?7:2;c.strokeStyle=ink;c.stroke();}
  disc(c,267,198,10,ink);
 }else if(n%4===2){
  disc(c,340,119,55,ink);
  for(let i=0;i<14;i++){const p=[];for(let x=0;x<=480;x+=10)p.push([x,225+i*8+32*Math.sin(x/81+i*.22)+17*Math.sin(x/38)]);line(c,p,ink,2.4);}
 }else{
  for(let j=0;j<5;j++)for(let i=0;i<8;i++){
   const x=32+i*54,y=76+j*49;if((i+j+n)%3)rect(c,ink,x,y,12+(j%3)*10,38);else disc(c,x+18,y+19,18,ink);
  }
 }
 type(c,'INDEPENDENT RECORDINGS',24,38,16,ink);
 type(c,title,22,414,58,'#fff4dd');line(c,[[24,435],[455,435]],ink,2);
 type(c,'STEREO     /     EP SERIES',24,461,15,ink);type(c,String(n+1).padStart(2,'0'),412,461,18,ink);c.restore();
}

export function dressMarket(T,world,structuralSeams){
 const {ink,wall,floor,finish}=printShop(T,world,55,70,2048);
 const cream='#f7edcf',tangerine='#e88150',green='#184b46',teal='#8bdcca';
 function eventPrint(title,second,details,accent=teal,aspect=2.5){
  return ink(aspect,(c,w,h)=>{
   rect(c,green,0,0,w,h);rect(c,accent,0,0,12,h);
   for(let i=0;i<14;i++)line(c,[[335+i*9,0],[290+i*9,h*.50],[365+i*9,h]],accent,1.5);
   type(c,second,26,h*.20,Math.min(20,h*.15),accent,364);
   type(c,title,24,h*.62,Math.min(71,h*.38),cream,405);
   rect(c,accent,27,h*.75,186,2);type(c,details,27,h*.91,Math.min(20,h*.13),cream,415);
  });
 }
 const opening=ink(2.82,(c,w,h)=>{
  horizon(c,w,h,true);
  type(c,'TRC   /   SOUND MARKET',20,27,14,teal);
  type(c,'音の市',17,90,62,cream);
  rect(c,'#112e35',0,h-33,w,33);
  type(c,'←   A    展示ホール',18,h-10,17,cream);
  type(c,'B    ライブホール   →',307,h-10,17,cream,158);
 });
 wall(opening,55,1.97,126.525,8.1,2.87);
 const aFlag=eventPrint('A  展示','HALL A','頒布・試聴',tangerine,1.05),bFlag=eventPrint('B  LIVE','HALL B','LIVE SESSION',teal,1.05);
 wall(aFlag,11.1,2.32,112.19,1.65,2.85);wall(bFlag,99.0,2.32,113.19,1.65,2.85);
 const tape=ink(4,(c,w,h)=>{rect(c,'#b98c51',0,0,w,h);for(let x=14;x<w;x+=58)rect(c,'#3f4b4a',x,h*.26,31,h*.48);});
 for(const x of [44,66])for(const z of [127.5,131.2,134.9])floor(tape,x,.012,z,.13,3.1);
 const bill=ink(1.6,(c,w,h)=>{
  rect(c,green,0,0,w,h);type(c,'本日のタイムテーブル',20,53,36,cream);rect(c,teal,20,67,440,3);
  for(const [i,[hour,act]]of [['11:00','開場  /  RECORD FAIR'],['13:00','LOW TIDE'],['14:30','SOFT SIGNAL'],['16:00','AFTER HOURS']].entries()){
   const y=109+i*48;type(c,hour,22,y,24,teal);type(c,act,139,y,25,cream);rect(c,'#47716b',20,y+12,438,1);
  }
 });
 wall(bill,49.424,2.25,83.7,3.36,1.46,Math.PI/2);
 wall(bill,60.576,2.25,91.7,3.36,1.46,-Math.PI/2);
 const drop=eventPrint('音','SOUND MARKET','TRC   /   音の市',tangerine,.53);
 for(const [x,z,flag]of [[47.2,86.42,aFlag],[62.8,94.42,bFlag]]){
  wall(flag,x,1.5,z,3.6,2.72);
  wall(drop,x,1.5,z-5.44,1.4,2.72,Math.PI);
 }
 const lineup=ink(3.4,(c,w,h)=>{
  horizon(c,w,h,false);
  type(c,'B    /    TOKYO LIVE SERIES',16,23,12,'#a3ecff');
  type(c,'NIGHT SESSION',14,68,33,cream,246);
  type(c,'LOW TIDE    +    SOFT SIGNAL',16,87,12,'#fc9aa8');
 });
 wall(lineup,92.4,4.11,31.19,14.6,4.3);
 const battens=ink(.4,(c,w,h)=>{
  rect(c,'#192b3b',0,0,w,h);
  for(let i=0;i<10;i++){
   rect(c,i%3?'#407083':'#abd6d2',48*i+4,0,9,h);
   rect(c,'#ecb266',48*i+4,h*.7,10,h*.23);
  }
 });
 for(const x of [84.6,100.2])wall(battens,x,4.11,31.2,.92,4.3);
 const equalizer=ink(6,(c,w,h)=>{
  rect(c,'#162637',0,0,w,h);
  for(let i=0;i<80;i++){
   const a=4+Math.abs(Math.sin(i*.31)*Math.cos(i*.08))*32;
   rect(c,i*6,h/2-a,4,a*2,i%5?'#8ce0e4':'#ffa175');
  }
 });
 for(const [x,z,w,d] of [[82,41,8,4],[97.5,51,7,4]]){
  for(const dir of [-1,1]){
   wall(equalizer,x,2.2,z+dir*(d/2+.026),w-.18,.61,dir===1?0:Math.PI);
   wall(battens,x+dir*(w/2+.014),1.35,z,d-.28,2.38,dir*Math.PI/2);
  }
 }
 const freight=eventPrint('LOW TIDE','TOUR EQUIPMENT','STAGE B   /   搬入機材',teal,3.2);
 wall(freight,97.5,1.33,53.035,2.8,.87);wall(freight,82,1.33,43.035,2.8,.87);
 wall(freight,103.04,-2.44,48,2.15,.70,Math.PI/2);
 const albums=releases.map((_,n)=>ink(1,(c,w,h)=>jacket(c,w,h,n)));
 for(const [island,x,z,width] of [[0,21,41,8],[1,32.5,51,7]]){
  const color=island?'#38445e':'#8a4636';
  const cloth=ink(4,(c,w,h)=>{
   rect(c,color,0,0,w,h);for(let i=0;i<w;i+=32)rect(c,'rgba(15,18,28,.22)',i,h*.42,4,h*.58);
   type(c,(island?'A-02':'A-01')+'   /   RECORD BAR',15,h*.19,18,cream);
   rect(c,cream,0,h-7,w,3);
  });
  wall(cloth,x,1.25,z+.052,width-.32,2.22);
  const depth=island?3:4;
  for(const dir of [-1,1]){
   const side=x+dir*(width/2+.012);
   wall(cloth,side,1.26,z-depth/2,depth-.26,2.3,dir*Math.PI/2);
   wall(albums[island*6+(dir>0?2:4)],side+.01*dir,1.4,z-depth/2,1.34,1.34,dir*Math.PI/2);
  }
  wall(cloth,x,1.25,z-depth-.052,width-.32,2.22,Math.PI);
  for(let j=0;j<6;j++){
   const cx=x+(j-2.5)*(width-.75)/6;
   wall(albums[island*6+j],cx,1.47,z+.070,.80,.80);
   wall(albums[island*6+5-j],cx,1.47,z-depth-.070,.80,.80,Math.PI);
  }
 }
 const ticket=ink(6,(c,w,h)=>{rect(c,cream,0,0,w,h);type(c,'新譜    ¥1,000     /     試聴できます',12,52,35,green);});
 for(const [x,z]of [[21,41],[32.5,51]])wall(ticket,x,.79,z+.073,2.8,.38);
 const metal=ink(4,(c,w,h)=>{rect(c,'#a7aea4',0,0,w,h);rect(c,'#57625f',0,0,w,19);});
 for(const [x,z,w]of [[55,100,18],[27.25,57.5,6.3],[94,107.7,11]])floor(metal,x,.009,z,w,.06);
 // Continue each structural bay down the actual wall panels. Clip the reveal
 // to the shell height bands, including the holes for doors and upper links.
 for(const [x,inside,top]of [[8,1,9.2],[41,-1,9.2],[71,1,7.6],[104,-1,7.6]]){
  for(const z of [35,41,47,53])for(const seam of structuralSeams){
   if(seam.axis!=='z'||Math.abs(seam.a.x-(x-55))>.001||
      z-70<Math.min(seam.a.z,seam.b.z)||z-70>=Math.max(seam.a.z,seam.b.z))continue;
   const lo=Math.max(1.2,seam.base),hi=Math.min(top-2.16,seam.height);
   if(hi>lo)wall(metal,x+inside*.166,(lo+hi)/2,z,.045,hi-lo,inside*Math.PI/2);
  }
 }
 finish();
}

export function dressClub(T,world,wallEdges){
 const {ink,wall,floor,face,finish}=printShop(T,world,17,21,1024);
 const brass='#b58965',cream='#ffeac5',violet='#b99aee';
 // One printed batch also carries the overhead rig. No per-strip lights,
 // alpha blending or animated geometry, even at the centre of the atrium.
 const panel=ink(2,(c,w,h)=>{
  rect(c,'#141631',0,0,w,h);
  for(let i=0;i<28;i++){
   const rad=14+5.4*i;
   c.beginPath();c.arc(w/2,h*.62,rad,-Math.PI*.9,-.31);
   c.lineWidth=i%4===0?3:1.3;c.strokeStyle=i%4===0?'#83e2ff':'#7162df';c.stroke();
  }
  for(let j=0;j<14;j++){
   const p=[];
   for(let i=0;i<=w;i+=4)p.push([i,h*.68+Math.cos(i/48+j*.12)*25+Math.sin(i/26)*11+j*4]);
   line(c,p,j%4?'#b77aff':'#ffbeb5',2.3);
  }
  disc(c,w/2,h*.59,30,'#ffa692');disc(c,w/2,h*.59,23,'#1d224b');
  for(const side of [-1,1])for(let i=0;i<5;i++)rect(c,'#474185',w/2+side*(186+i*10),30,3,101);
 });
 wall(panel,17,10.5,14.025,12.8,6.18);
 const strip=(core,edge)=>ink(6,(c,w,h)=>{
  rect(c,edge,0,0,w,h);rect(c,core,0,h*.33,w,h*.34);
 });
 const ultraviolet=strip('#eedaff','#6945be'),ice=strip('#c7ffff','#3973ab'),amber=strip('#ffdead','#974867');
 const graphite=ink(2,(c,w,h)=>rect(c,'#222238',0,0,w,h));
 const glowing=[ultraviolet,ice,amber];
 const orbit=(a,r,y)=>[17+r*Math.cos(a),y,20.3+r*Math.sin(a)];
 for(const [r,y,tile] of [[2.13,12.85,ice],[3.48,13.48,ultraviolet],[4.86,13.95,amber]]){
  for(let i=0;i<48;i++){
   const a=i*Math.PI/24,b=(i+1)*Math.PI/24;
   face(graphite,orbit(a,r,y),orbit(b,r,y),orbit(b,r,y+.15),orbit(a,r,y+.15));
   face(i%12===0?graphite:tile,orbit(a,r-.14,y),orbit(b,r-.14,y),orbit(b,r,y),orbit(a,r,y));
   if(i%8===0)face(graphite,orbit(a,r,y+.15),orbit(a+.012,r,y+.15),orbit(a+.012,r,14.15),orbit(a,r,14.15));
  }
 }
 const stacks=ink(.68,(c,w,h)=>{
  rect(c,'#151627',0,0,w,h);
  for(let i=0;i<15;i++){
   const x=i*32+8;
   rect(c,'#373544',x,0,18,h);rect(c,'#77708e',x,0,3,h);
   rect(c,i%2?'#c594ff':'#7ce8ff',x,h*.48+Math.cos(i*.8)*110,6,170);
  }
 });
 for(const side of [-1,1]){
  wall(stacks,17+side*4.98,5.93,14.022,3.78,2.47);
  wall(stacks,17+side*3.01,5.95,15.2,2.34,2.42,side*Math.PI/2);
  wall(stacks,17+side*3.01,12.46,3.48,1.72,3.22,side*Math.PI/2);
  wall(stacks,17+side*1.68,1.7,35.32,.59,3.21);
  wall(ice,17+side*1.27,1.73,36.328,.065,3.25);
  wall(amber,17+side*1.93,8.88,37.535,.08,3.24);
  for(let j=0;j<6;j++){
   const x=17+side*(3.3+j*.58);
   face(glowing[j%3],[x-.05,7.24,14.045],[x+.05,7.24,14.045],[x+side*.62+.05,8.85+j*.67,14.045],[x+side*.62-.05,8.85+j*.67,14.045]);
  }
 }
 for(const [y,z]of [[3.6,16.47],[10.8,4.47]]){
  wall(stacks,17,y+.54,z,5.92,.87);
  wall(ultraviolet,17,y+2.76,z,5.15,.058);
 }
 // Floor details stop before the plant markings. Recessed lanes on the
 // upper storey and alternating bars echo the rhythm of the ceiling portals.
 for(let j=0;j<4;j++){
  const w=13.8-j*1.8,z=10.6-j*1.9;
  for(const side of [-1,1]){
   floor(j%2?ice:ultraviolet,17+side*(w/2-.49),10.814,z,.92,.06);
   wall(j%2?ice:ultraviolet,17+side*(w/2-.07),13.81,z+.25,.095,.31);
  }
 }
 for(const side of [-1,1]){
  for(const [x,z,y,d]of [[17+side*3.04,38.73,.012,4.42],[17+side*3.04,39.48,7.212,2.92]]){
   floor(side<0?amber:ice,x,y,z,.11,d);
   for(let j=0;j<8;j++)floor(graphite,x+side*.21,y,z-d/2+.18+j*.32,.2,.105);
  }
 }
 const shelves=ink(2.7,(c,w,h)=>{
  rect(c,'#322225',0,0,w,h);
  for(let row=0;row<2;row++){
   const y=(row+1)*h/2-9;
   for(let i=0;i<16;i++){
    const x=13+i*29,body=23+(i*17+row*9)%20;
    rect(c,['#a4602f','#554839','#9c6c42','#696451'][(i+row)%4],x,y-body,15,body);
    rect(c,'#997153',x+4,y-body-10,7,11);rect(c,'#cfbca1',x+2,y-body+10,11,9);
    rect(c,'#e0a85f',x+2,y-body+2,2,7);
   }
   rect(c,'#21171b',0,y,w,8);rect(c,'#f0b16a',0,y+1,w,2);
  }
 });
 for(const x of [12.5,21.5])wall(shelves,x,1.98,16.018,2.72,1.08);
 for(const [i,x]of [15.0,16.35,17.72,19.0].entries()){
  const poster=ink(.76,(c,w,h)=>{
   jacket(c,w,h*.78,[4,1,7,2][i]);rect(c,'#202333',0,h*.78,w,h*.22);
   type(c,['LATE SET','SUBMERGE','ROOM 04','PHASE'][i],20,h*.91,57,cream);
   type(c,'WOMB    /    DOORS 22:00',22,h*.97,19,violet);
  });
  wall(poster,x,1.95+(i%2)*.12,30.014+i*.001,1.27,1.65);
 }
 const slats=ink(3.2,(c,w,h)=>{
  rect(c,'#37343f',0,0,w,h);
  for(let x=0;x<w;x+=20){rect(c,'#252732',x,0,5,h);rect(c,'#67616d',x+5,0,2,h);}
 });
 const join=ink(4,(c,w,h)=>{rect(c,'#432f2c',0,0,w,h);rect(c,brass,0,10,w,22);});
 for(const {x,z,X,Z}of wallEdges){
  const dx=X-x,dz=Z-z,len=Math.hypot(dx,dz);
  const nx=-Math.sign(dz)*.012,nz=Math.sign(dx)*.012,angle=Math.atan2(-dz,dx);
  const n=Math.max(1,Math.ceil(len/2.5));
  for(let i=0;i<n;i++){
   const t=(i+.5)/n;wall(slats,17+x+t*dx+nx,2.68,21+z+t*dz+nz,len/n,.77,angle);
  }
  wall(join,17+(x+X)/2+nx,1.025,21+(z+Z)/2+nz,len,.065,angle);
 }
 const lamp=ink(4,(c,w,h)=>{
  rect(c,'#3a414c',0,0,w,h);rect(c,'#e6e2d2',7,h*.28,w-14,h*.4);
 });
 const stencil=ink(2.6,(c,w,h)=>{
  rect(c,'#424852',0,0,w,h);rect(c,'#adb5b8',8,8,5,h-16);
  type(c,'STAGE CREW',26,h*.48,46,'#dce0dc');type(c,'S3   /   CONTROL ACCESS',28,h*.79,23,'#b7c0c2');
 });
 wall(stencil,17,8.82,38.02,2.32,1.05);wall(lamp,17,9.88,38.02,1.65,.14);
 const cove=ink(4,(c,w,h)=>{
  rect(c,'#382c49',0,0,w,h);rect(c,'#684d84',0,h*.32,w,h*.5);rect(c,'#d7b4ff',0,h*.68,w,h*.14);
 });
 wall(cove,12.384,7.99,21.8,1.95,.105,-Math.PI/2);
 const magenta=ink(4,(c,w,h)=>{
  rect(c,'#69384e',0,0,w,h);rect(c,'#e884bd',0,h*.28,w,h*.42);
 });
 for(const [z,w]of [[10.6,13.8],[8.7,12],[6.8,10.2],[4.9,8.4]]){
  wall(magenta,17,14.042,z+.242,w-.16,.070);
 }
 for(const [x,z,w]of WOMB_CORES)for(let f=0;f<3;f++){
  wall(lamp,x+w/2,3.6*f+3.12,z+.017,1.45,.11);
 }
 const stringer=ink(4,(c,w,h)=>{
  rect(c,'#343c46',0,0,w,h);rect(c,'#958775',0,0,w,13);
 });
 for(const r of WOMB_STAIRS){
  const z0=21+r.minZ,z1=21+r.maxZ;
  const y0=r.direction<0?r.base+r.height:r.base,y1=2*r.base+r.height-y0;
  const left=r.minX+17,right=r.maxX+17;
  // Vertical sloping trim hugs the outer shaft wall; no piece crosses a tread.
  const west=r.direction<0,x=west?left+.012:right-.012;
  const a=[x,y0+.24,z0],b=[x,y1+.24,z1],c=[x,y1+.42,z1],d=[x,y0+.42,z0];
  if(west)face(stringer,b,a,d,c);else face(stringer,a,b,c,d);
 }
 // Mosaic facets are shaded once against a stylised club light rig. Only the
 // small DJ display animates. The reflected light pattern is fixed to the ceiling.
 const silver=['#262837','#6d7691','#bdc5d8','#f1e5ff','#d0a9de','#9bccda','#fff3d6'].map(color=>ink(1,(c,w,h)=>rect(c,color,0,0,w,h)));
 const sphere=(a,b)=>[17+.915*Math.cos(b)*Math.cos(a),12.2+.915*Math.sin(b),20.3+.915*Math.cos(b)*Math.sin(a)];
 const tau=Math.PI*2;
 for(let j=0;j<15;j++)for(let i=0;i<30;i++){
  const a=tau*i/30,b=-Math.PI/2+Math.PI*j/15;
  const shine=Math.sin(a*3+b*4)+.60*Math.cos(b*8-a);
  const tile=silver[shine>1.10?6:shine>.87?5:shine>.57?4:shine>.28?3:shine>-.1?2:shine>-.64?1:0];
  face(tile,sphere(a+.009,b+.008),sphere(a+.009,b+.20),sphere(a+.20,b+.20),sphere(a+.20,b+.008));
 }
 const fleck=ink(1,(c,w,h)=>{
  for(let i=8;i>=0;i--){const k=(i+2)/11;rect(c,'rgba(228,215,255,'+(.09+(8-i)*.045)+')',(1-k)*w/2,(1-k)*h/2,k*w,k*h);}
 });
 for(let i=0;i<154;i++){
  const a=i*2.39996,r=1.2+5.5*Math.sqrt((i+.5)/154);
  const x=17+r*Math.cos(a),z=21.2+r*Math.sin(a);
  floor(fleck,x,14.149,z,.083+(i%4)*.047,.11+(i%3)*.045,true);
  if(i<66)wall(fleck,10.018,10.92+(i%7)*.43,14.6+((i*2.137)%13.6),.10+(i%3)*.04,.09,Math.PI/2);
 }
 finish();
 const material=graphics.T?waveformSurface(T):new T.ShaderMaterial({
  uniforms:{time:{value:0}},
  vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec2 v;uniform float time;
   void main(){
    float x=v.x*32.,t=time*.46;
    float envelope=.16+.47*abs(sin(floor(x)*.28+t)*cos(floor(x)*.12-t*.56));
    float bar=(1.-smoothstep(envelope,envelope+.025,abs(v.y-.5)*2.))*step(.13,fract(x));
    vec3 col=mix(vec3(.57,.36,.85),vec3(.99,.61,.39),v.x);
    gl_FragColor=vec4(mix(vec3(.072,.070,.119),col,bar*.85),1.);
   }`
 });
 const display=new T.Mesh(new T.PlaneGeometry(5.15,.69),material);
 display.position.set(0,5.0,-4.575);display.name='Venue / DJ waveform';display.raycast=()=>{};world.add(display);
 return time=>{material.uniforms.time.value=time;};
}
