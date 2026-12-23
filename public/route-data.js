// The plan includes slopes, doors, gate endpoints and damageable shapes.
// Increment the format when the sampling rules change.
export function planKey(plan){
 let hash=1;
 for(const c of JSON.stringify(plan))hash=Math.imul(hash,31)+c.charCodeAt(0)|0;
 return 'routes-1-'+hash;
}
export function decodeRoutes(data,plan){
 const {nodes,offsets,dest,weight,special,openings,bounds}=data;
 if(data.key!==planKey(plan)||!Array.isArray(data.grid?.cells)||
    data.grid.cells.some(([,ids])=>ids.some(id=>!Number.isInteger(id)||id<0||id>=data.grid.count))||!bounds||!Array.isArray(nodes)||nodes.length===0||
    offsets.length!==nodes.length+1||offsets[0]!==0||offsets.at(-1)!==dest.length||
    weight.length!==dest.length||!Array.isArray(openings)||!Array.isArray(special)||
    offsets.some((k,i)=>!Number.isInteger(k)||k<offsets[i-1])||
    dest.some((id,i)=>!Number.isInteger(id)||id<0||id>=nodes.length||!(weight[i]>0)))
   throw Error('Invalid route bake');
 return {...data,offsets:Int32Array.from(offsets),dest:Int32Array.from(dest),weight:Float64Array.from(weight)};
}
