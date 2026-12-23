import {gzipSync,gunzipSync} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {architectureBatches} from '../public/architecture.js';
import {behind,sector,sectorBox,stageKey} from '../public/visibility-grid.js';

// Only diagonals of two complementary right triangles can certify a rectangle.
// No proxies from collision walls, breakable objects or doors are occluders.
function merge(walls,a,b){
 const groups=new Map();
 for(const w of walls){
  const key=w.filter((x,k)=>k!==a&&k!==b).join();
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(w);
 }
 const out=[];
 for(const group of groups.values()){
  let last;
  for(const w of group.sort((x,y)=>x[a]-y[a])){
   if(last&&last[b]>=w[a])last[b]=Math.max(last[b],w[b]);
   else {last=w.slice();out.push(last);}
  }
 }
 return out;
}
function extract(raw,batches){
 const view=new DataView(raw),rects=new Map(),walls=[];
 const coord=(at,k)=>view.getInt16(at+k*2,true)/200;
 const boxes=[],ranges=[];
 batches.forEach((batch,batchId)=>{
  const bins=new Map();
  let start=0;
  const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const p of batch.parts){
   for(let i=0;i<p.n;i++)for(let k=0;k<3;k++){
    const x=coord(p.offset+i*12,k);
    box[k]=Math.min(x,box[k]);box[k+3]=Math.max(x,box[k+3]);
   }
   if(batch.target)continue;
   const ids=new Uint32Array(raw,p.offset+p.n*12,p.len);
   for(let i=0;i<p.len;i+=3){
    const a=p.offset+ids[i]*12,b=p.offset+ids[i+1]*12,c=p.offset+ids[i+2]*12;
    const key=Math.floor(coord(a,0)/7)+','+Math.floor((coord(a,1)+.02)/4.2)+','+Math.floor(coord(a,2)/7);
    let cluster=bins.get(key);
    if(!cluster){
     cluster={bounds:[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],spans:[]};
     bins.set(key,cluster);
    }
    const {bounds,spans}=cluster;
    for(let axis=0;axis<3;axis++){
     bounds[axis]=Math.min(bounds[axis],coord(a,axis),coord(b,axis),coord(c,axis));
     bounds[axis+3]=Math.max(bounds[axis+3],coord(a,axis),coord(b,axis),coord(c,axis));
    }
    if(spans.length&&spans.at(-1)===start+i)spans[spans.length-1]+=3;
    else spans.push(start+i,start+i+3);
    for(let k=0;k<3;k++){
     const plane=coord(a,k);
     if(plane!==coord(b,k)||plane!==coord(c,k))continue;
     const u=(k+1)%3,v=(k+2)%3;
     const x=[coord(a,u),coord(b,u),coord(c,u)],y=[coord(a,v),coord(b,v),coord(c,v)];
     const l=Math.min(...x),r=Math.max(...x),d=Math.min(...y),t=Math.max(...y);
     if(r-l<.04||t-d<.04||x.some(n=>n!==l&&n!==r)||y.some(n=>n!==d&&n!==t))continue;
     let mask=0;
     for(let j=0;j<3;j++)mask|=1<<((x[j]===r?1:0)+(y[j]===t?2:0));
     if(![7,11,13,14].includes(mask))continue;
     const wall=[k,plane,l,r,d,t],key=wall.join(',');
     const set=rects.get(key)||0;
     if(set&(1<<({7:14,14:7,11:13,13:11})[mask]))walls.push(wall);
     rects.set(key,set|(1<<mask));
    }
   }
   start+=p.len;
  }
  if(batch.target)bins.set('target',{bounds:box,spans:[0,batch.len]});
  for(const {bounds,spans} of bins.values()){
   boxes.push(bounds);ranges.push([batchId,spans]);
  }
 });
 const area=w=>(w[3]-w[2])*(w[5]-w[4]);
 const merged=merge(merge(merge(walls,2,3),4,5),2,3).filter(w=>area(w)>8);
 return {walls:merged.sort((a,b)=>area(b)-area(a)).slice(0,120),boxes,ranges};
}
for(const id of ['womb','trc','hashimoto','hirakata']){
 const read=name=>gunzipSync(readFileSync(new URL('../public/architecture/'+id+name,import.meta.url)));
 const raw=Uint8Array.from(read('.bin')).buffer;
 const batches=architectureBatches(new DataView(raw),id);
 const {walls,boxes,ranges}=extract(raw,batches);
 const {nodes}=JSON.parse(read('.routes.bin'));
 const regions=new Set(nodes.flatMap(p=>[sector(p.x,p.y+1,p.z),sector(p.x,p.y+1.65,p.z)]));
 const hidden={};
 let total=0;
 for(const key of regions){
  const eye=sectorBox(key),ids=[];
  const candidates=walls.filter(([k,x,l,r,b,t])=>{
   // The projected interval must at least overlap the rectangle.
   const u=(k+1)%3,v=(k+2)%3;
   return (eye[k]>x+.12||eye[k+3]<x-.12)&&l<eye[u+3]+95&&r>eye[u]-95&&b<eye[v+3]+95&&t>eye[v]-95;
  });
  for(let n=0;n<boxes.length;n++){
   if(candidates.some(w=>behind(eye,boxes[n],w)))ids.push(n);
  }
  if(ids.length)hidden[key]=ids;
  total+=ids.length;
 }
 const json=JSON.stringify({key:stageKey(raw),batches:batches.length,hidden,ranges});
 const out=new URL('../public/architecture/'+id+'.visibility.bin',import.meta.url);
 if(process.argv.includes('--check'))assert.equal(json===gunzipSync(readFileSync(out)).toString(),true,id+' stale visibility');
 else writeFileSync(out,gzipSync(json,{level:9}));
 console.log(id,'walls',walls.length,'cells',regions.size,'groups',boxes.length,'hidden pairs',total);
}
