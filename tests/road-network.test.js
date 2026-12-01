import test from 'node:test';import assert from 'node:assert/strict';
import {prepareRoadNetwork,buildRoadSurfaces,polygonArea,intersect,inside,union,subtract,corridor} from '../src/road-network.js';
import {buildCrossings,crossingPaint,crossingClearance} from '../src/crossing-builder.js';
import {trafficControls,lineMarkings,markingPolicy,overlaps} from '../src/lane-markings.js';
import {roadLevels} from '../src/road-layout.js';
import {pathSample,pathLength} from '../src/geometry.js';
const road=(id,highway,line,widthM=8,tags={},walk=0)=>{const f={id,tags:{highway,...tags},geometry:{type:'LineString',coordinates:line}},p={id:highway==='footway'?'road.path':highway==='primary'?'road.arterial':'road.local'},s={widthM,leftM:walk,rightM:walk,surface:'asphalt',markings:highway==='primary'};return {f,p,s,line,levels:roadLevels(f.tags,s)};};
const node=(id,tags,p)=>({id,tags,geometry:{type:'Point',coordinates:p}});
const area=(a,b)=>polygonArea(intersect(a,b));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,JSON.stringify({a,b}));
test('carriageways, curbs, sidewalks and paths are disjoint at same-grade junctions',()=>{
 const a=road('a','primary',[[-50,0],[0,0],[50,0]],8,{},2),b=road('b','residential',[[0,-30],[0,0],[0,30]],6,{},1.5),p=road('p','footway',[[-15,-20],[-15,20]],2.4),bridge=road('bridge','residential',[[15,-20],[15,20]],5,{bridge:'yes'},1);
 const net=prepareRoadNetwork([a,b,p,bridge]),{results}=buildRoadSurfaces(net,()=>true);
 const [A,B,P,G]=results;
 for(const x of [A,B]){close(area(x.asphalt,x.curb),0);close(area(x.asphalt,x.sidewalk),0);close(area(x.curb,x.sidewalk),0);}
 for(const k of ['asphalt','curb','sidewalk'])for(const l of ['asphalt','curb','sidewalk'])close(area(A[k],B[l]),0);
 for(const x of [A,B])for(const k of ['asphalt','curb','sidewalk'])close(area(P.asphalt,x[k]),0);
 assert.ok(inside([0,0],A.asphalt)&&!inside([0,0],B.asphalt));assert.ok(area(A.asphalt,G.asphalt)>0);assert.ok(polygonArea(P.asphalt)>0);
});
test('context-only road clips an owned road identically regardless of feature order',()=>{
 const a=road('a','primary',[[-30,0],[30,0]],8,{},2),b=road('b','residential',[[0,-30],[0,30]],6,{},1);
 const x=buildRoadSurfaces(prepareRoadNetwork([a,b]),r=>r.f.id==='b').results;
 const y=buildRoadSurfaces(prepareRoadNetwork([b,a]),r=>r.f.id==='b').results;
 assert.equal(x.length,1);close(polygonArea(x[0].asphalt),polygonArea(y[0].asphalt));close(area(x[0].asphalt,y[0].asphalt),polygonArea(x[0].asphalt));
});
test('visual path snapping closes short approaching gaps without changing input or connecting across layers',()=>{
 const a=road('a','footway',[[-10,0],[0,0]],1.4),b=road('b','footway',[[.6,0],[10,0]],1.4),c=road('c','footway',[[20,0],[30,0]],1.4),d=road('d','footway',[[30.5,0],[40,0]],1.4,{bridge:'yes'});
 const net=prepareRoadNetwork([a,b,c,d]);assert.deepEqual(a.line.at(-1),[0,0]);assert.ok(Math.abs(net.roads[0].line.at(-1)[0]-.6)<.001);assert.deepEqual(net.roads[2].line.at(-1),[30,0]);
});
test('diagonal explicit crossing follows actual connecting ways and takes their wider width',()=>{
 const r=road('r','primary',[[-50,0],[50,0]],8,{},2),cross=road('cross','footway',[[-2,-4],[2,4]],1.4,{footway:'crossing'}),a=road('a','footway',[[-5,-10],[-2,-4]],2.2),b=road('b','footway',[[2,4],[5,10]],3.4),m=node('marker',{highway:'crossing','crossing:markings':'zebra'},[0,0]);
 const net=prepareRoadNetwork([r,cross,a,b]),s=buildRoadSurfaces(net,()=>true),cs=buildCrossings(net,[m],s.masks);
 assert.equal(cs.length,1);const c=cs[0];assert.equal(c.id,'cross');assert.equal(c.width,3.4);assert.ok(c.dir[0]>.4&&c.dir[1]>.8);assert.equal(c.type,'zebra');
 const paint=crossingPaint(c);assert.ok(paint.length>3);for(const p of paint)assert.ok(Math.abs(area(p,s.masks(c.road).asphalt)-polygonArea(p))<.001,'paint must remain on the road surface');
 const explicit=road('cross','footway',[[-2,-4],[2,4]],2,{footway:'crossing',width:'2.5','crossing:markings':'zebra'});
 const other=prepareRoadNetwork([r,explicit,a,b]),o=buildRoadSurfaces(other,()=>true);assert.equal(buildCrossings(other,[m],o.masks)[0].width,2.5);
});
test('crossing node fallback uses opposed path endpoints and unmarked crossings stay unmarked',()=>{
 const r=road('r','primary',[[-40,0],[40,0]],8),a=road('a','footway',[[-3,-10],[-1.6,-4]],2),b=road('b','footway',[[1.6,4],[3,10]],2.8);
 const net=prepareRoadNetwork([r,a,b]),s=buildRoadSurfaces(net,()=>true);
 const c=buildCrossings(net,[node('m',{highway:'crossing',crossing:'traffic_signals'},[0,0])],s.masks)[0];assert.equal(c.width,2.8);assert.ok(c.dir[0]>.3);assert.equal(c.type,'furt');
 assert.equal(buildCrossings(net,[node('m',{highway:'crossing','crossing:markings':'no'},[0,0])],s.masks).length,0);
});
test('signal stop is upstream of the mapped crossing and lane dashes reserve the same interval',()=>{
 const r=road('r','primary',[[-50,0],[50,0]],8,{lanes:'2'}),net=prepareRoadNetwork([r]),s=buildRoadSurfaces(net,()=>true);
 const m=node('m',{highway:'crossing',crossing:'traffic_signals'},[0,0]),signal=node('s',{highway:'traffic_signals','traffic_signals:direction':'forward'},[0,0]);const cs=buildCrossings(net,[m,signal],s.masks),t=trafficControls(net,[m,signal],cs,pathSample),c=cs[0],range=crossingClearance(c);
 assert.equal(t.controls.length,1);assert.ok(t.controls[0].at<range.from);assert.ok(t.controls[0].width>3.9);
 const n=net.roads[0],marks=lineMarkings(n,pathLength(n.line),pathSample,()=>true,t.reserved.get(n));assert.ok(marks.length>4);for(const mark of marks){const x=mark.line.map(p=>p[0]+50);assert.equal(overlaps(Math.min(...x),Math.max(...x),t.reserved.get(n)),false);}
});
test('two-way residential and shared streets get cartographic markings; driveways and explicit no do not',()=>{
 assert.equal(markingPolicy(road('r','residential',[[0,0],[60,0]],6),60),true);
 assert.equal(markingPolicy(road('r','residential',[[0,0],[60,0]],4),60),true);
 assert.equal(markingPolicy(road('r','residential',[[0,0],[60,0]],6,{lane_markings:'no'}),60),false);
 assert.equal(markingPolicy(road('r','service',[[0,0],[60,0]],6,{service:'driveway'}),60),false);
 assert.equal(markingPolicy(road('r','living_street',[[0,0],[60,0]],6),60),true);
});

test('parking access preserves the main road sidewalk and cuts the curb only at the driveway',()=>{const a=road('main','primary',[[-40,0],[40,0]],8,{},2),b=road('drive','service',[[0,0],[0,20]],3,{service:'driveway'},0);const {results}=buildRoadSurfaces(prepareRoadNetwork([a,b]),()=>true);const [main,drive]=results;assert.ok(inside([0,5],main.sidewalk));assert.ok(!inside([0,5],drive.asphalt));assert.ok(inside([0,8],drive.asphalt));close(area(main.sidewalk,drive.asphalt),0);assert.ok(!inside([0,4.1],main.curb));});

test('integer overlays preserve holes and islands, mixed ring orientation and negative coordinates',()=>{
 const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
 const a=[[ring(-100,-100,100,100).reverse(),ring(-50,-50,50,50)]],island=[[ring(-10,-10,10,10)]];
 const result=union([a,island]);close(polygonArea(result),30400);assert.ok(inside([0,0],result));assert.ok(!inside([25,25],result));
 close(polygonArea(subtract(result,[island])),30000);close(polygonArea(intersect(result,island)),400);
});
test('near-coincident winding road masks terminate and remain finite',()=>{
 const l=Array.from({length:100},(_,i)=>[-4000+i*.8,-3000+Math.sin(i*.27)*.11]);
 const a=road('a','primary',l,6,{},1.5),b=road('b','residential',l.map(([x,z],i)=>[x,z+(i%2?.0001:-.0001)]),5,{},1);
 const result=buildRoadSurfaces(prepareRoadNetwork([a,b]),()=>true).results;
 assert.ok(polygonArea(result[0].asphalt)>300);assert.ok(result.every(x=>['asphalt','sidewalk','curb'].every(k=>Number.isFinite(polygonArea(x[k])))));
 assert.ok(polygonArea(corridor(l,3,3))>300);
});
