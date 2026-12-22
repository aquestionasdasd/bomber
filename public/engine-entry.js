import * as T from './vendor/three.module.js';
import { graphics } from './graphics.js';

import { fetchArchitecture } from './architecture.js';
const buildings = Promise.all(['womb','trc','hashimoto','hirakata'].map(fetchArchitecture));
import atlases from './studio/atlases.js';
graphics.atlases=atlases;

const params=new URLSearchParams(location.search);
const quality=params.get('quality');
const edge=/Edg\//.test(navigator.userAgent);
graphics.economy=quality==='fast'||(edge&&quality!=='high');
const choice=params.get('renderer')||(graphics.economy?'webgl2':'auto');
const canvas=document.getElementById('game');
if(choice!=='classic' && params.get('lowLatencyCanvas')!=='1'){
  try {
    const renderer=new T.WebGPURenderer({canvas,antialias:!graphics.economy,alpha:false,
      powerPreference:'high-performance',forceWebGL:choice==='webgl2'});
    await renderer.init();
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
