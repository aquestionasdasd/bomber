import * as T from './vendor/three.module.js';
import { aimContext, graphics, renderProfile } from './graphics.js';

import { fetchArchitecture } from './architecture.js';
import { loadAvatarSurfaces } from './avatar-surfaces.js';
import {loadAvatarGeometry} from './avatar-preparation.js';
void loadAvatarSurfaces();
void loadAvatarGeometry();
const buildings = Promise.all(['womb','trc','hashimoto','hirakata'].map(fetchArchitecture));
import atlases from './studio/atlases.js';
graphics.atlases=atlases;

const params=new URLSearchParams(location.search);
const profile=renderProfile(navigator.userAgent,params);
graphics.economy=profile.economy;
if(graphics.economy)document.documentElement.dataset.economy='true';
const canvas=document.getElementById('game');
if(profile.backend!=='classic'){
  try {
    const antialias=!profile.economy;
    const context=profile.lowLatency?aimContext(canvas,antialias):undefined;
    const renderer=new T.WebGPURenderer({canvas,context,antialias,alpha:false,
      powerPreference:'high-performance',forceWebGL:profile.backend==='webgl2'});
    await renderer.init();
    graphics.lowLatency=!!context?.getContextAttributes?.()?.desynchronized;
    graphics.renderer=renderer;
    graphics.T=T;
    graphics.backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL2 / TSL';
    renderer.onDeviceLost=info=>{
      console.error('Rendering device lost',info);
      const error=document.getElementById('error');
      error.hidden=false;
      error.textContent='描画デバイスの接続が切れました。再読み込みしてください。';
    };
  }catch(error){
    console.warn('TSL renderer unavailable',error);
    canvas.replaceWith(canvas.cloneNode(false));
  }
}
document.documentElement.dataset.renderer=graphics.backend;
try {
  await buildings;
  await import('./game.js');
} catch (error) {
  const message=document.getElementById('error');
  message.hidden=false;
  message.textContent='ステージの読み込みに失敗しました。再読み込みしてください。 '+error.message;
  throw error;
}
