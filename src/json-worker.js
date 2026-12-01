// Version-local, dependency-free JSON loader; uses the same bounded job lifecycle.
import {fetchJson,parseJsonBytes} from './chunk-source.js';
self.onmessage=async({data:m})=>{
 if(m.type==='init'){self.postMessage({type:'ready'});return;}
 if(m.type!=='compile'||m.kind!=='json')return;
 try{const {value,metrics}=m.raw instanceof ArrayBuffer?parseJsonBytes(m.raw):await fetchJson(m.url);self.postMessage({type:'result',kind:'json',id:m.id,url:m.url,value,metrics});}
 catch(e){self.postMessage({type:'error',id:m.id,message:String(e?.stack??e)});}
};
