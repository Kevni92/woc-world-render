// Deterministic stratified selection, independent of manifest ordering.
export function chooseSample(records,limit=16){
 const ranked=[...records].sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id));
 const selected=new Map(),add=r=>{if(r&&selected.size<limit)selected.set(r.id,r);};
 // Dense, sparse, and typical workloads plus a large context halo.
 for(const q of [1,.75,.5,.25,0])add(ranked[Math.floor(q*(ranked.length-1))]);
 add([...ranked].sort((a,b)=>b.contextCount-a.contextCount||a.id.localeCompare(b.id))[0]);
 const categories=['building','bridge','rail','forest','business','terrainBoundary','road','parking','water'];
 for(const category of categories){if([...selected.values()].some(r=>r.categories.includes(category)))continue;add(ranked.find(r=>r.categories.includes(category)));}
 // Spread remaining slots across the density distribution instead of filling
 // only with cheap empty tiles. Every selected chunk is tested in all LODs.
 for(let i=1;i<=limit;i++)add(ranked[Math.floor(i*(ranked.length-1)/(limit+1))]);
 for(const r of ranked)add(r);
 const covered=[...new Set([...selected.values()].flatMap(r=>r.categories))].sort();
 return {ids:[...selected.keys()],covered,available:[...new Set(ranked.flatMap(r=>r.categories))].sort()};
}
export function checkDetailOwnership(chunk,meta){
 if(!meta.detailCells&&!chunk.detailCells)return;
 if(!Array.isArray(chunk.detailCells)||!Array.isArray(meta.detailCells)||chunk.detailCells.length!==meta.detailCells.length)throw Error('Missing detail-cell metadata '+meta.id);
 const ids=new Set(chunk.features.map(f=>f.id)),seen=new Set(),cells=new Map(meta.detailCells.map(c=>[c.id,c]));
 for(const cell of chunk.detailCells){
  const m=cells.get(cell.id);
  if(!m||JSON.stringify(cell.featureBounds)!==JSON.stringify(m.featureBounds)||cell.featureCount!==m.featureCount||!Array.isArray(cell.featureIds)||cell.featureIds.length!==m.featureCount)throw Error('Invalid detail-cell metadata '+cell.id);
  if(cell.buildingCandidates!==undefined||m.buildingCandidates!==undefined){if(!Array.isArray(cell.buildingCandidates)||!Array.isArray(m.buildingCandidates)||cell.buildingCandidates.length!==m.buildingCandidates.length)throw Error('Missing building candidate metadata '+cell.id);const candidates=new Set();for(const [i,b] of cell.buildingCandidates.entries()){const mb=m.buildingCandidates[i];if(candidates.has(b.id)||!cell.featureIds.includes(b.id)||b.id!==mb.id||JSON.stringify(b.bounds)!==JSON.stringify(mb.bounds)||b.heightAllowanceM!==mb.heightAllowanceM)throw Error('Invalid building candidate owner '+b.id);candidates.add(b.id);}}
  cells.delete(cell.id);
  for(const id of cell.featureIds){if(!ids.has(id)||seen.has(id))throw Error('Duplicate or foreign detail-cell owner '+id);seen.add(id);}
 }
 if(seen.size!==ids.size||cells.size)throw Error('Incomplete detail-cell ownership '+meta.id);
}
