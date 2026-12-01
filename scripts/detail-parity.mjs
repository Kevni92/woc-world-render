import assert from 'node:assert/strict';
import {BUILDING_DETAIL_GROUPS} from '../src/building-detail-compiler.js';
// Compare triangle / instance multisets rather than batch boundaries. The
// order of material batches is intentionally different when cells are split.
export function detailSignature(payloads){
 const records=[];
 for(const p of payloads)for(const k of BUILDING_DETAIL_GROUPS)for(const e of p.groups[k]){
  if(e.kind==='instances'){for(let i=0;i<e.matrices.length/16;i++)records.push(JSON.stringify([k,e.material,e.primitive,...e.matrices.slice(i*16,i*16+16),...(e.elevations?.slice(i*2,i*2+2)??[])]));}
  else {const attrs=Object.entries(e.geometry.attributes).sort(([a],[b])=>a.localeCompare(b)),n=e.geometry.attributes.position.array.length/3,idx=e.geometry.index;for(let i=0;i<(idx?.length??n);i+=3){const vertices=[0,1,2].map(j=>{const v=idx?idx[i+j]:i+j;return attrs.map(([name,a])=>[name,...a.array.slice(v*a.itemSize,(v+1)*a.itemSize)]);});records.push(JSON.stringify([k,e.material,vertices]));}}
 }
 return records.sort();
}
export function assertDetailParity(full,patches){assert.deepEqual(detailSignature(patches),detailSignature([full]),'Split building decoration differs from full compilation');}
