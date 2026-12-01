// Camera-space selection before expensive geometry compilation. The microcell
// index is render-only metadata; original feature ownership stays unchanged.
import {qualityRank} from './geometry-lod.js';
const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
export function viewportPlan(index,{intersects,centerDistance,quality='coarse',scale=1,forced=[],limit=40}){
 const force=new Set(forced),visible=[],details=[];
 for(const meta of index.chunks){
  const cells=meta.detailCells;if(!Array.isArray(cells)||!cells.length)throw Error('Missing detail cells '+meta.id);
  let count=0,features=0,distance=Infinity,nearestBuilding=Infinity;
  for(const cell of cells){
   const b=cell.featureBounds,range=cell.terrainRangeM??[0,0],low=range[0]*scale-5,high=range[1]*scale+(cell.heightAllowanceM??45);
   const generic=intersects(b,low,high);let buildingDistance=Infinity,buildingCount=0;for(const candidate of cell.buildingCandidates){const range=candidate.terrainRangeM??cell.terrainRangeM??[0,0],lo=range[0]*scale-5,hi=range[1]*scale+candidate.heightAllowanceM;if(intersects(candidate.bounds,lo,hi)){buildingCount++;buildingDistance=Math.min(buildingDistance,centerDistance(candidate.bounds,(lo+hi)/2));}}if(buildingCount)nearestBuilding=Math.min(nearestBuilding,buildingDistance);if(!generic&&!buildingCount)continue;count++;features+=cell.featureCount;const d=Math.min(generic?centerDistance(b,(low+high)/2):Infinity,buildingDistance);distance=Math.min(distance,d);if(buildingCount)details.push({chunkId:meta.id,cellId:cell.id,distance:buildingDistance,featureCount:cell.featureCount,buildingCount});
  }
  if(count||force.has(meta.id)){visible.push({meta,distance,count,features,nearestBuilding,forced:force.has(meta.id)});}
 }
 visible.sort((a,b)=>Number(b.forced)-Number(a.forced)||Number(Number.isFinite(b.nearestBuilding))-Number(Number.isFinite(a.nearestBuilding))||(Number.isFinite(a.nearestBuilding)&&Number.isFinite(b.nearestBuilding)?a.nearestBuilding-b.nearestBuilding:0)||a.distance-b.distance||b.count-a.count||a.meta.id.localeCompare(b.meta.id));
 const ranked=visible.map(v=>v.meta);
 const selected=ranked.slice(0,limit);
 const selectionSet=new Set(selected.map(m=>m.id));
 return {detailCells:details.filter(d=>selectionSet.has(d.chunkId)).sort((a,b)=>a.distance-b.distance||a.cellId.localeCompare(b.cellId)),selection:selected.map(meta=>({meta,quality,visible:true})),visibleIds:ranked.filter(m=>selectionSet.has(m.id)).map(m=>m.id),visibleCells:visible.filter(v=>selectionSet.has(v.meta.id)).reduce((n,v)=>n+v.count,0),visibleFeaturesEstimate:visible.filter(v=>selectionSet.has(v.meta.id)).reduce((n,v)=>n+v.features,0)};
}
export const satisfiesQuality=(resident,target)=>qualityRank(resident)>=qualityRank(target)&&qualityRank(target)>=0;
