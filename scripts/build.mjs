import {cp,mkdir,rm,readFile,writeFile,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=resolve(root,'dist');
try{await access(resolve(root,'node_modules/three/build/three.module.js'));}catch{throw Error('Three.js fehlt. Zuerst npm install ausführen.');}
await rm(dist,{recursive:true,force:true});await mkdir(dist,{recursive:true});
for(const f of ['index.html','map.js','world.js','details.js','render-config.json','demo-region.json','src','legacy'])await cp(resolve(root,f),resolve(dist,f),{recursive:true});
for(const f of ['build','examples/jsm','LICENSE']){const target=resolve(dist,'vendor/three',f);await mkdir(dirname(target),{recursive:true});await cp(resolve(root,'node_modules/three',f),target,{recursive:true});}
const legacy=resolve(dist,'legacy/index.html');await writeFile(legacy,(await readFile(legacy,'utf8')).replace('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js','../vendor/three/build/three.module.js').replace('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/','../vendor/three/examples/jsm/'));
try{await access(resolve(root,'demo-data/index.json'));await cp(resolve(root,'demo-data'),resolve(dist,'demo-data'),{recursive:true});}catch(e){if(e.code!=='ENOENT')throw e;console.log('Kein OSM-Import vorhanden; nur Breakwater wird angeboten.');}
await writeFile(resolve(dist,'.nojekyll'),'');console.log('Static demo ready in dist/');
