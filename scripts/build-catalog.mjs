// Compact OSM metadata only; no scene, Mesh or WebGL creation.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {classify,roadStyle} from '../src/classifier.js';
import {layoutBusinesses} from '../src/business-layout.js';
import {lines,polygons,bounds,inPolygon,GridIndex,pathSample,pathLength} from '../src/geometry.js';
import {urbanBase} from '../src/yard-layout.js';
import {buildingFootprints} from '../src/building-layout.js';
import {grade,roadLevels} from '../src/road-layout.js';
import {collectTransitLocations} from '../src/transit-layout.js';
export function buildCatalog(directory,index,config){
 const businesses=[],transit=[];
 for(const meta of index.chunks){
  const c=JSON.parse(readFileSync(join(directory,meta.id+'.json'),'utf8')),owned=new Set(c.features.map(f=>f.id)),features=[...c.features,...(c.context??[])],environment=features.map(f=>({f,p:classify(f,config)})).filter(x=>x.p);
  const known=environment.filter(x=>owned.has(x.f.id));
  const urban=new GridIndex();for(const {f,p} of environment)if(p.family==='building'||p.family==='area'&&urbanBase(p.id))for(const r of (p.family==='building'?buildingFootprints(f):polygons(f.geometry))){const b=bounds(r[0]);if(p.family==='building')urban.add([b[0]-55,b[1]-55,b[2]+55,b[3]+55],{rings:r,b,building:true});else urban.add(b,{rings:r});}
  const isUrban=q=>urban.query(q).some(o=>o.building?(q[0]>=o.b[0]-55&&q[0]<=o.b[2]+55&&q[1]>=o.b[1]-55&&q[1]<=o.b[3]+55):inPolygon(q,o.rings));
  const roads=[];for(const {f,p} of environment)if(p.family==='road'&&grade(f.tags)>=0&&(!f.tags.tunnel||f.tags.tunnel==='no'))for(const line of lines(f.geometry)){const q=pathSample(line,pathLength(line)/2)?.p;if(!q)continue;const s=roadStyle(f.tags,p,isUrban(q));roads.push({f,p,line,s,levels:roadLevels(f.tags,s)});}
  for(const b of layoutBusinesses(features,environment,roads,owned)){const {id,type,label,signText,name,brand,tags,position,displayPosition,roofPosition,buildingId,buildingHeight,classificationBasis,overview,source}=b;businesses.push({id,type,label,signText,name,brand,tags,position,displayPosition,roofPosition,buildingId,buildingHeight,classificationBasis,overview,source,roofRings:null,sign:null,chunkId:meta.id});}
  for(const l of collectTransitLocations({known,environment,roads}))transit.push({...l,chunkId:meta.id});
 }
 businesses.sort((a,b)=>a.id.localeCompare(b.id));transit.sort((a,b)=>a.id.localeCompare(b.id));
 for(const list of [businesses,transit])if(new Set(list.map(x=>x.id)).size!==list.length)throw Error('Duplicate catalog ID');
 const data={version:1,frameId:index.frameId,businesses,transit};
 writeFileSync(join(directory,'catalog.json'),JSON.stringify(data));return data;
}
