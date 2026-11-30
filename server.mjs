import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('./dist/',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.wasm':'application/wasm','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'};
const server=createServer(async(req,res)=>{try{let path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);if(path.endsWith('/'))path+='index.html';const f=resolve(base,'.'+path);if(!f.startsWith(base.endsWith(sep)?base:base+sep))return res.writeHead(403).end();if(!(await stat(f)).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream','Cache-Control':'no-store'}).end(await readFile(f));}catch{res.writeHead(404).end('Not found');}});server.listen(Number(process.env.PORT||8000),'127.0.0.1',()=>console.log(`WOC: http://127.0.0.1:${server.address().port}/`));
