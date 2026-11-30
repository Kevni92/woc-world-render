import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import {WorldRenderer} from '../src/world-renderer.js';
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const index=json('demo-data/index.json'),config=json('render-config.json');
const shard=Number(process.argv[2]??0),total=Number(process.argv[3]??1);
const scene=new THREE.Scene(),r=new WorldRenderer(scene,config,{frameId:index.frameId,groundBounds:index.bounds});
const selected=index.chunks.filter((_,i)=>i%total===shard);
for(const {id} of selected){
 const c=json('demo-data/'+id+'.json'),t=performance.now();
 console.log('[chunk start]',id,'owned',c.features.length,'context',c.context?.length??0,'rssMiB',Math.round(process.memoryUsage().rss/1048576));
 r.setChunk(c);
 console.log('[chunk done]',id,Math.round(performance.now()-t)+'ms','rssMiB',Math.round(process.memoryUsage().rss/1048576));
}
console.log('[shard done]',shard);r.dispose();
