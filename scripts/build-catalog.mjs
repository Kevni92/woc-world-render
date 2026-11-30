// Compact OSM metadata only; no scene, Mesh or WebGL creation.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {classify,roadStyle} from '../src/classifier.js';
import {layoutBusinesses} from '../src/business-layout.js';
import {lines} from '../src/geometry.js';
import {grade,roadLevels} from '../src/road-layout.js';
import {collectTransitLocations} from '../src/transit-layout.js';
export function buildCatalog(directory,index,config){
 const businesses=[],transit=[];
 for(const meta of index.chunks){
  const c=JSON.parse(readFileSync(join(directory,meta.id+'.json'),'utf8')),owned=new Set(c.features.map(f=>f.id)),features=[...c.features,...(c.context??[])],environment=features.map(f=>({f,p:classify(f,config)})).filter(x=>x.p);
  const known=environment.filter(x=>owned.has(x.f.id));
  const roads=[];for(const {f,p} of environment)if(p.family==='road'&&grade(f.tags)>=0&&(!f.tags.tunnel||f.tags.tunnel==='no'))for(const line of lines(f.geometry)){if(line.length<2)continue;const s=roadStyle(f.tags,p,false);roads.push({f,p,line,s,levels:roadLevels(f.tags,s)});}
  for(const b of layoutBusinesses(features,environment,roads,owned)){const {id,type,label,name,brand,position,displayPosition,roofPosition,buildingId,classificationBasis,overview}=b;businesses.push({id,type,label,name,brand,position,displayPosition,roofPosition,buildingId,classificationBasis,overview,chunkId:meta.id});}
  for(const l of collectTransitLocations({known,environment,roads}))transit.push({...l,chunkId:meta.id});
 }
 businesses.sort((a,b)=>a.id.localeCompare(b.id));transit.sort((a,b)=>a.id.localeCompare(b.id));
 for(const list of [businesses,transit])if(new Set(list.map(x=>x.id)).size!==list.length)throw Error('Duplicate catalog ID');
 const data={version:1,frameId:index.frameId,businesses,transit};
 writeFileSync(join(directory,'catalog.json'),JSON.stringify(data));return data;
}
