// Local-only development server. Uses installed Three.js if present, CDN otherwise.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,sep,extname} from 'node:path';
const base=fileURLToPath(new URL('.',import.meta.url));
const local=existsSync(resolve(base,'node_modules/three/build/three.module.js'));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8'};
const server=createServer(async(req,res)=>{
 try{const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);const file=resolve(base,'.'+(path==='/'?'/index.html':path));if(!file.startsWith(base.endsWith(sep)?base:base+sep))return res.writeHead(403).end();
 if(!['.html','.js','.mjs','.json'].includes(extname(file))||!(await stat(file)).isFile())return res.writeHead(404).end();let content=await readFile(file);if(file===resolve(base,'index.html')&&local)content=content.toString().replace('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js','/node_modules/three/build/three.module.js').replace('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/','/node_modules/three/examples/jsm/');
 res.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':'no-store'}).end(content);
 }catch{res.writeHead(404).end('Not found');}
});server.listen(Number(process.env.PORT||8000),'127.0.0.1',()=>console.log(`WOC: http://127.0.0.1:${server.address().port} (${local?'lokales Three.js':'CDN'})`));
