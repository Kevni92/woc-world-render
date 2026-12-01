// Explicit parent partitions of whole-feature ownership cells. Parents are
// compact raster representations of simplified OSM features, not duplicate
// pickable meshes. Rendering a parent and its child features is exclusive.
export function validateHierarchy(index){
 const h=index.lodHierarchy;if(!h)return null;
 if(h.version!==1||h.baseSizeM!==500||index.chunkSizeM!==500||!Array.isArray(h.levels)||h.levels.length!==2)throw Error('Invalid LOD hierarchy');
 const children=new Map(index.chunks.map(c=>[c.id,c]));
 for(const [i,level] of h.levels.entries()){
  const size=1000*2**i,seen=new Set(),parentIds=new Set();
  if(level.sizeM!==size||!Array.isArray(level.parents))throw Error('Invalid parent level');
  for(const p of level.parents){
   const b=p.cellBounds;if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[0]%size||b[1]%size||b[2]!==b[0]+size||b[3]!==b[1]+size||p.id!==`p_${size}_${b[0]/size}_${b[1]/size}`||parentIds.has(p.id)||!Array.isArray(p.children)||!p.children.length)throw Error('Invalid parent cell');
   parentIds.add(p.id);
   for(const id of p.children){const c=children.get(id)?.cellBounds;if(!c||seen.has(id)||c[0]<b[0]||c[1]<b[1]||c[2]>b[2]||c[3]>b[3])throw Error('Invalid or duplicate parent child '+id);seen.add(id);}
  }
  if(seen.size!==children.size)throw Error('Incomplete parent coverage');
 }
 return h;
}
export class ParentCoverage{
 constructor(index){this.hierarchy=validateHierarchy(index);if(!this.hierarchy)throw Error('Missing LOD hierarchy');this.children=new Map(index.chunks.map(c=>[c.id,c]));}
 // Each resident owner replaces only its own raster features immediately.
 plan(residents,overview){const covered=new Set(),parents=[];const level=this.hierarchy.levels[overview?1:0];for(const p of level.parents){if(overview){parents.push(p.id);continue;}for(const id of p.children)if(residents.has(id))covered.add(id);if(p.children.some(id=>!residents.has(id)))parents.push(p.id);}return {covered,parents,sizeM:level.sizeM};}
 validateFeatures(features){for(const f of features)if(!this.children.has(f.ownerChunkId))throw Error('Invalid overview owner '+f.id);}
}
