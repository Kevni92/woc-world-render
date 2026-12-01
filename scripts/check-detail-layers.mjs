// Real dataset parity + measured cold costs for individual 100 m building
// cells. No frame-rate or device-specific latency claim is made by this test.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {TerrainField} from '../src/terrain.js';
import {compileChunk,validateCompiledChunk,transferList} from '../src/geometry-compiler.js';
import {compileBuildingDetails,prepareBuildingDetailContext} from '../src/building-detail-compiler.js';
import {assertDetailParity} from './detail-parity.mjs';
import {percentiles} from '../src/performance-metrics.js';
const directory=process.argv[2]??'demo-data',out=process.argv[3]??'detail-layer-comparison.json',json=p=>JSON.parse(readFileSync(p,'utf8')),index=json(join(directory,'index.json')),config=json('render-config.json'),manifest=json(join(directory,'terrain/index.json')),terrain=new TerrainField(manifest,{frameId:index.frameId,scale:config.terrainScale});
for(const t of manifest.tiles)terrain.setTile(json(join(directory,'terrain',t.id+'.json')));
const ranked=index.chunks.filter(c=>c.detailCells?.length).sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id));
const selected=new Set([.5,.75,.9,1].map(q=>ranked[Math.min(ranked.length-1,Math.floor(q*ranked.length))].id));
const rows=[];const bytes=p=>transferList(p).reduce((n,b)=>n+b.byteLength,0);
for(const id of selected){const chunk=json(join(directory,id+'.json'));let start=performance.now();const full=compileChunk(chunk,config,{terrain}),fullMs=performance.now()-start;start=performance.now();const base=compileChunk(chunk,config,{terrain,separateBuildingDetails:true}),baseMs=performance.now()-start;validateCompiledChunk(base);assert.deepEqual(base.groups.structures,full.groups.structures);start=performance.now();const context=prepareBuildingDetailContext(chunk,config),planMs=performance.now()-start,patches=[],cells=[];
 for(const cell of chunk.detailCells){start=performance.now();const p=compileBuildingDetails(chunk,config,{terrain,cellId:cell.id,context});const ms=performance.now()-start;validateCompiledChunk(p);patches.push(p);cells.push({id:cell.id,features:p.stats.features,ms,bytes:bytes(p)});}
 assertDetailParity(full,patches);const active=cells.filter(c=>c.features>0);rows.push({id,fullMs,baseMs,planMs,fullBytes:bytes(full),baseBytes:bytes(base),cells,activeCellCompile:percentiles(active.map(c=>c.ms))});
}
assert.ok(rows.some(r=>r.cells.some(c=>c.features>0)),'No actual building detail cells');const report={rows,allCellCompile:percentiles(rows.flatMap(r=>r.cells.filter(c=>c.features>0).map(c=>c.ms)))};writeFileSync(out,JSON.stringify(report,null,2));console.log('PERF-011 DETAIL LAYER '+JSON.stringify(report));
