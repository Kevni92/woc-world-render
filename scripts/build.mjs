import {cp,mkdir,rm,readFile,writeFile,access,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build as bundle} from 'esbuild';
import {buildCatalog} from './build-catalog.mjs';
import {validateChunkIndex} from '../src/chunk-index.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2),size=args.length===2&&args[0]==='--chunk-size'&&[2000,1000,500,250].includes(Number(args[1]))?Number(args[1]):null;
if(args.length&&!size)throw Error('Usage: node scripts/build.mjs [--chunk-size 2000|1000|500|250]');
const dist=resolve(root,size?'perf-dist/'+size:'dist'),dataDir=resolve(root,size?'perf-data/'+size:'demo-data');
try{await access(resolve(root,'node_modules/three/build/three.module.js'));}catch{throw Error('Three.js fehlt. Zuerst npm install ausführen.');}
await rm(dist,{recursive:true,force:true});await mkdir(dist,{recursive:true});
for(const f of ['index.html','render-config.json','demo-region.json','src'])await cp(resolve(root,f),resolve(dist,f),{recursive:true});
// A new module directory prevents cached ES modules from different releases mixing.
const hash=createHash('sha256');
async function hashPath(f){const entries=await readdir(resolve(root,f),{withFileTypes:true}).catch(e=>{if(e.code==='ENOTDIR')return null;throw e;});if(entries){for(const e of entries.sort((a,b)=>a.name.localeCompare(b.name)))await hashPath(f+'/'+e.name);}else{hash.update(f);hash.update(await readFile(resolve(root,f)));}}
for(const f of ['index.html','render-config.json','demo-region.json','package.json','scripts/build.mjs','src'])await hashPath(f);
const revision=/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??'')?process.env.GITHUB_SHA.slice(0,12):hash.digest('hex').slice(0,12);
await cp(resolve(root,'src'),resolve(dist,'src-'+revision),{recursive:true});
await bundle({entryPoints:[resolve(root,'src/chunk-worker.js')],outfile:resolve(dist,'src-'+revision,'chunk-worker.bundle.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',legalComments:'inline'});
// Bundle the application module graph as one local ES module. Keep its
// original directory/filename so import.meta.url, worker URLs and browser
// regressions resolve exactly as before. Other source modules remain
// available for diagnostic imports and the independent compiler benchmark.
await bundle({entryPoints:[resolve(root,'src/demo.js')],outfile:resolve(dist,'src-'+revision,'demo.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',legalComments:'inline'});
await bundle({entryPoints:[resolve(root,'src/json-worker.js')],outfile:resolve(dist,'src-'+revision,'json-worker.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',legalComments:'inline'});
const index=resolve(dist,'index.html');
const html=await readFile(index,'utf8');
if(!html.includes("./src/demo.js"))throw Error('Demo entrypoint missing');
const versionedHtml=html.replaceAll('./src/demo.js','./src-'+revision+'/demo.js').replace('Chunk Renderer · V0.3','Chunk Renderer · V0.3 · Build '+revision);
await writeFile(index,versionedHtml);
await writeFile(resolve(dist,'preview-'+revision+'.html'),versionedHtml);
console.log('Browser build: '+revision);
for(const f of ['build','examples/jsm','LICENSE']){const target=resolve(dist,'vendor/three',f);await mkdir(dirname(target),{recursive:true});await cp(resolve(root,'node_modules/three',f),target,{recursive:true});}
// Clipper's browser distribution retains its embedded Boost license notice.
const polyVendor=resolve(dist,'vendor/clipper-lib');
await mkdir(polyVendor,{recursive:true});
await cp(resolve(root,'node_modules/clipper-lib/clipper.js'),resolve(polyVendor,'clipper.js'));
await writeFile(resolve(polyVendor,'index.js'),"import './clipper.js';\nif(!globalThis.ClipperLib)throw Error('Integer polygon clipping unavailable');\nexport default globalThis.ClipperLib;\n");
await access(resolve(dataDir,'index.json')).catch(()=>{throw Error('OSM-Demodaten fehlen. Zuerst python scripts/demo_dataset.py build ausführen (oder prepare für neue Daten).');});
const region=JSON.parse(await readFile(resolve(root,'demo-region.json'),'utf8')),manifest=JSON.parse(await readFile(resolve(dataDir,'index.json'),'utf8'));
validateChunkIndex(manifest,size??region.chunkSizeM);
if(size)await writeFile(resolve(dist,'demo-region.json'),JSON.stringify({...region,chunkSizeM:size},null,2));
if(manifest.name!==region.name||manifest.source!==region.source||manifest.projection!==region.projection||JSON.stringify(manifest.bboxWgs84)!==JSON.stringify(region.bboxWgs84)||manifest.coastal!==(region.coastal??true))throw Error('OSM-Snapshot passt nicht zur Demo-Region. Zuerst python scripts/demo_dataset.py build ausführen (oder prepare für neue Daten).');
const snapshot=JSON.parse(await readFile(resolve(root,region.snapshotPbf.replace(/\.pbf$/,'.manifest.json')),'utf8'));
if(manifest.snapshotSha256!==snapshot.snapshotSha256||!manifest.snapshotSha256)throw Error('Generierte Chunks passen nicht zum PBF-Snapshot. Python scripts/demo_dataset.py build ausführen.');
if(region.terrain){let present=true;try{await access(resolve(root,region.terrain.snapshot));}catch{present=false;}if(!present||!manifest.terrain||createHash('sha256').update(await readFile(resolve(root,region.terrain.snapshot))).digest('hex')!==manifest.terrain.snapshotSha256)throw Error('Terrain-Snapshot und generierte Chunks stimmen nicht überein. Dataset build ausführen.');}
await cp(dataDir,resolve(dist,'demo-data'),{recursive:true});
await access(resolve(dist,'demo-data/overview.json'));
const catalog=buildCatalog(resolve(dist,'demo-data'),manifest,JSON.parse(await readFile(resolve(root,'render-config.json'),'utf8')));
console.log('Compact catalog:',catalog.businesses.length,'businesses,',catalog.transit.length,'transit locations');
await writeFile(resolve(dist,'.nojekyll'),'');console.log('Static demo ready in dist/');
