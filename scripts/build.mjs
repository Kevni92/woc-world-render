import {cp,mkdir,rm,readFile,writeFile,access,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=resolve(root,'dist');
try{await access(resolve(root,'node_modules/three/build/three.module.js'));}catch{throw Error('Three.js fehlt. Zuerst npm install ausführen.');}
await rm(dist,{recursive:true,force:true});await mkdir(dist,{recursive:true});
for(const f of ['index.html','map.js','world.js','details.js','render-config.json','demo-region.json','src','legacy'])await cp(resolve(root,f),resolve(dist,f),{recursive:true});
// A new module directory prevents cached ES modules from different releases mixing.
const hash=createHash('sha256');
for(const f of ['index.html','render-config.json','world.js','scripts/build.mjs',...(await readdir(resolve(root,'src'))).sort().map(f=>'src/'+f)]){hash.update(f);hash.update(await readFile(resolve(root,f)));}
const revision=/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??'')?process.env.GITHUB_SHA.slice(0,12):hash.digest('hex').slice(0,12);
await cp(resolve(root,'src'),resolve(dist,'src-'+revision),{recursive:true});
const index=resolve(dist,'index.html');
const html=await readFile(index,'utf8');
if(!html.includes("./src/demo.js"))throw Error('Demo entrypoint missing');
const versionedHtml=html.replace('./src/demo.js','./src-'+revision+'/demo.js').replace('Chunk Renderer · V0.3','Chunk Renderer · V0.3 · Build '+revision);
await writeFile(index,versionedHtml);
await writeFile(resolve(dist,'preview-'+revision+'.html'),versionedHtml);
console.log('Browser build: '+revision);
for(const f of ['build','examples/jsm','LICENSE']){const target=resolve(dist,'vendor/three',f);await mkdir(dirname(target),{recursive:true});await cp(resolve(root,'node_modules/three',f),target,{recursive:true});}
const legacy=resolve(dist,'legacy/index.html');await writeFile(legacy,(await readFile(legacy,'utf8')).replace('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js','../vendor/three/build/three.module.js').replace('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/','../vendor/three/examples/jsm/'));
try{await access(resolve(root,'demo-data/index.json'));await cp(resolve(root,'demo-data'),resolve(dist,'demo-data'),{recursive:true});}catch(e){if(e.code!=='ENOENT')throw e;console.log('Kein OSM-Import vorhanden; nur Breakwater wird angeboten.');}
await writeFile(resolve(dist,'.nojekyll'),'');console.log('Static demo ready in dist/');
