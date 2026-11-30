import {crossingType,grade,projectOnRoad,roadRank,motorRoad} from './road-layout.js';
import {metres} from './classifier.js';
import {isPath,intersect,polygonArea} from './road-network.js';
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1],cross=(a,b)=>a[0]*b[1]-a[1]*b[0],sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],dist=(a,b)=>Math.hypot(...sub(a,b)),normal=d=>[-d[1],d[0]],move=(p,d,n)=>[p[0]+d[0]*n,p[1]+d[1]*n],unit=(a,b)=>{const d=dist(a,b);return d>.001?sub(b,a).map(x=>x/d):null;};
const box=(p,r)=>[p[0]-r,p[1]-r,p[0]+r,p[1]+r];
const explicit=r=>r.f.tags.footway==='crossing'||r.f.tags.cycleway==='crossing'||r.f.tags.path==='crossing';
const featurePoints=f=>f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.type==='MultiPoint'?f.geometry.coordinates:[];
const isMarker=f=>f.tags.highway==='crossing'||f.tags.highway==='traffic_signals'&&crossingType(f.tags);
const compare=(a,b)=>a.f.id.localeCompare(b.f.id);
export function segmentIntersection(a,b,c,d){const u=sub(b,a),v=sub(d,c),den=cross(u,v);if(Math.abs(den)<1e-8)return null;const w=sub(c,a),s=cross(w,v)/den,t=cross(w,u)/den;if(s<-.00001||s>1.00001||t<-.00001||t>1.00001)return null;return move(a,u,Math.max(0,Math.min(1,s)));}
function lineHits(a,b){const out=[];for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){const p=segmentIntersection(a[i-1],a[i],b[j-1],b[j]);if(!p)continue;const dir=unit(a[i-1],a[i]),roadDir=unit(b[j-1],b[j]);if(dir&&roadDir&&Math.abs(dot(dir,roadDir))<.85&&!out.some(q=>dist(q.p,p)<.15))out.push({p,dir,roadDir});}return out;}
const widthTag=t=>metres(t.width)??metres(t.est_width);
function adjacentWidths(q,dir,road,network,excluded){
 const widths=[];for(const r of network.query(box(q,road.s.widthM+9))){if(!isPath(r)||r===excluded||grade(r.f.tags)!==grade(road.f.tags)||explicit(r))continue;for(const i of [0,r.line.length-1]){const p=r.line[i],adj=r.line[i===0?1:i-1],d=unit(adj,p);if(!d)continue;const v=sub(p,q),along=dot(v,dir),lateral=Math.abs(dot(v,normal(dir)));if(Math.abs(along)<road.s.widthM*.25||Math.abs(along)>road.s.widthM+7||lateral>2.4||Math.abs(dot(d,dir))<.55||dot(d,dir)*along>0)continue;widths.push({side:Math.sign(along),width:r.s.widthM,p});}}
 return widths;
}
function endpointPair(q,road,roadDir,network){
 const n=normal(roadDir),sides=[[],[]];for(const r of network.query(box(q,road.s.widthM+9))){if(!isPath(r)||grade(r.f.tags)!==grade(road.f.tags)||explicit(r))continue;for(const i of [0,r.line.length-1]){const p=r.line[i],d=unit(r.line[i===0?1:i-1],p);if(!d)continue;const v=sub(p,q),side=dot(v,n),lat=Math.abs(dot(v,roadDir));if(Math.abs(side)<road.s.widthM*.3||Math.abs(side)>road.s.widthM+6||lat>4||dot(d,n)*side>=-.3)continue;sides[side<0?0:1].push({p,r});}}
 let best=null;for(const a of sides[0])for(const b of sides[1]){const d=unit(a.p,b.p);if(!d||Math.abs(dot(d,roadDir))>.8)continue;const l=segmentIntersection(a.p,b.p,move(q,roadDir,-20),move(q,roadDir,20));if(!l||dist(l,q)>3)continue;const score=dist(l,q)+.05*(dist(a.p,q)+dist(b.p,q));if(!best||score<best.score)best={p:l,dir:d,width:Math.max(a.r.s.widthM,b.r.s.widthM),score};}return best;
}
export function crossingFootprint(c){const n=normal(c.dir),a=move(c.p,c.dir,-c.halfLength),b=move(c.p,c.dir,c.halfLength),r=[move(a,n,-c.width/2),move(b,n,-c.width/2),move(b,n,c.width/2),move(a,n,c.width/2)];return [[ [...r,r[0]] ]];}
export function buildCrossings(network,features,masks){
 const marker=features.filter(isMarker).flatMap(f=>featurePoints(f).map(p=>({f,p}))).sort((a,b)=>a.f.id.localeCompare(b.f.id));const out=[];
 function add(f,r,p,dir,roadDir,tags,source,width){
  if(!crossingType(tags))return;const sin=Math.abs(cross(dir,roadDir));if(sin<.5)return;
  const adjacent=adjacentWidths(p,dir,r,network,source);const explicitWidth=widthTag(tags),w=Math.max(.8,Math.min(8,explicitWidth??(adjacent.length?Math.max(...adjacent.map(a=>a.width),width??0):width??2.2)));
  const c={id:f.id,road:r,p,dir,width:w,halfLength:(r.s.widthM/2+w/2*Math.abs(dot(dir,roadDir)))/sin+.25,type:crossingType(tags),source:source?'way':'node'};
  c.roadSurface=masks(r).asphalt;c.footprint=intersect(crossingFootprint(c),c.roadSurface);if(polygonArea(c.footprint)<.1)return;
  if(out.some(o=>o.road===r&&dist(o.p,p)<1.0))return;out.push(c);
 }
 // Crossing ways take precedence. A tagged road node can supply markings to the connected way.
 for(const w of network.roads.filter(explicit).sort(compare)){for(const r of network.query(w.box).filter(r=>motorRoad(r)&&grade(r.f.tags)===grade(w.f.tags)).sort(compare)){for(const hit of lineHits(w.line,r.line)){const m=marker.filter(x=>grade(x.f.tags)===grade(w.f.tags)&&dist(x.p,hit.p)<2.5).sort((a,b)=>dist(a.p,hit.p)-dist(b.p,hit.p))[0];const tags={...(m?.f.tags??{}),...w.f.tags};add(w.f,r,hit.p,hit.dir,hit.roadDir,tags,w,w.s.widthM);}}}
 for(const m of marker){if(!crossingType(m.f.tags))continue;const candidates=network.query(box(m.p,12)).filter(r=>motorRoad(r)&&grade(r.f.tags)===grade(m.f.tags)).map(r=>({r,n:projectOnRoad(m.p,r.line)})).filter(x=>x.n&&x.n.d<=Math.min(2.5,x.r.s.widthM/2)).sort((a,b)=>a.n.d-b.n.d||roadRank(b.r.f.tags)-roadRank(a.r.f.tags)||compare(a.r,b.r));if(!candidates.length)continue;const {r,n}=candidates[0];if(out.some(o=>o.road===r&&dist(o.p,n.p)<2.5))continue;
  const pair=endpointPair(n.p,r,n.dir,network);let dir=pair?.dir??normal(n.dir),p=pair?.p??n.p,width=pair?.width;
  if(!pair){const near=network.query(box(n.p,4)).filter(o=>isPath(o)&&grade(o.f.tags)===grade(r.f.tags)).map(o=>({o,n:projectOnRoad(n.p,o.line)})).filter(x=>x.n&&x.n.d<1&&Math.abs(dot(x.n.dir,n.dir))<.8).sort((a,b)=>a.n.d-b.n.d||compare(a.o,b.o))[0];if(near){dir=near.n.dir;width=near.o.s.widthM;}}
  add(m.f,r,p,dir,n.dir,m.f.tags,null,width);
 }
 return out;
}
function rectangle(p,d,w,l){const n=normal(d),a=move(p,d,-l/2),b=move(p,d,l/2),r=[move(a,n,-w/2),move(b,n,-w/2),move(b,n,w/2),move(a,n,w/2)];return [[[...r,r[0]]]];}
export function crossingPaint(c){const result=[],add=(p,d,w,l)=>{const m=intersect(rectangle(p,d,w,l),c.roadSurface);if(m.length)result.push(m);};
 if(c.type==='zebra'){for(let d=-c.halfLength+.25;d+.24<=c.halfLength;d+=.85)add(move(c.p,c.dir,d),c.dir,c.width,.48);}
 else{for(const side of [-1,1])for(let d=-c.halfLength+.26;d+.26<=c.halfLength;d+=.9)add(move(move(c.p,c.dir,d),normal(c.dir),side*(c.width/2-.07)),c.dir,.14,.52);}
 return result;
}
export function crossingClearance(c){const n=projectOnRoad(c.p,c.road.line);if(!n)return null;let lo=Infinity,hi=-Infinity;for(const poly of c.footprint)for(const p of poly[0]){const d=n.along+dot(sub(p,n.p),n.dir);lo=Math.min(lo,d);hi=Math.max(hi,d);}return Number.isFinite(lo)?{from:lo-.65,to:hi+.65}:null;}
