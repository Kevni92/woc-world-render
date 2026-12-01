import {validateHierarchy} from './parent-coverage.js';
// Additive demo index v2; the public WorldChunk wire format remains version 1.
const validBounds=b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]<=b[2]&&b[1]<=b[3];
const integer=n=>Number.isSafeInteger(n)&&n>=0;
export function validateChunkIndex(index,expectedSize){
 if(index?.version!==1||index.manifestVersion!==2||!integer(index.chunkSizeM)||index.chunkSizeM===0||
    (expectedSize!==undefined&&index.chunkSizeM!==expectedSize)||!validBounds(index.bounds)||
    !Array.isArray(index.chunks)||!index.chunks.length||typeof index.frameId!=='string')throw Error('Invalid chunk index/schema or chunk size mismatch');
 const seen=new Set(),size=index.chunkSizeM;
 for(const c of index.chunks){
  const m=/^c_(-?\d+)_(-?\d+)$/.exec(c.id);
  if(!m||seen.has(c.id)||!validBounds(c.cellBounds)||!validBounds(c.featureBounds)||!validBounds(c.bounds)||
     !integer(c.featureCount)||!c.featureCount||!integer(c.contextCount)||!integer(c.sizeBytes)||!c.sizeBytes)
   throw Error('Invalid chunk metadata: '+c.id);
  const x=Number(m[1]),z=Number(m[2]),cell=[x*size,z*size,(x+1)*size,(z+1)*size];
  if(cell.some((v,i)=>v!==c.cellBounds[i])||c.bounds.some((v,i)=>v!==c.featureBounds[i]))throw Error('Invalid chunk bounds: '+c.id);
  seen.add(c.id);
 }
 validateHierarchy(index);return index;
}
export function queryChunkIndex(index,bounds){
 if(!validBounds(bounds))throw Error('Invalid query bounds');
 return index.chunks.filter(({featureBounds:b})=>b[0]<=bounds[2]&&b[2]>=bounds[0]&&b[1]<=bounds[3]&&b[3]>=bounds[1]);
}
