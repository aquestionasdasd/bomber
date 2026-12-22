import {relight} from './studio.js';
import {TRC2_BAKE} from './trc2-bake.js';
import {TRC_BAKE} from './trc-bake.js';
import {TRC_LIGHTING_CONFIG as config,trcProbeAt} from './trc-lighting-config.js';
import {createStaticLighting} from './static-lighting.js';

export function createTrcLighting(T,world,lights=[],studio){
 return createStaticLighting(T,world,relight(lights,studio,false),{config,bake:studio?TRC2_BAKE:TRC_BAKE,prefix:'TRC / ',root:new URL(studio?'./lightmaps/trc2/':'./lightmaps/trc/',import.meta.url),metalName:name=>/steel|aluminium|trim|glass|album/.test(name),probeAt:trcProbeAt,signatureExtra:studio?.revision||''});
}
