// Deterministic, bounded procedural detail. The source polygons remain authoritative.
import * as THREE from 'three';
import {bounds,inPolygon,segmentDistance,stroke,flat,rand,points,polygons,lines,pathLength,pathSample} from './geometry.js';
const at=(q,d,n,u,v)=>[q[0]+d[0]*u+n[0]*v,q[1]+d[1]*u+n[1]*v];
const distanceToEdge=(q,rings)=>Math.min(...rings.flatMap(r=>r.slice(1).map((b,i)=>segmentDistance(q,r[i],b))));
const fits=(q,rings,r=0)=>inPolygon(q,rings)&&distanceToEdge(q,rings)>=r;
const box=(q,w,h,l,y,yaw=0)=>new THREE.BoxGeometry(w,h,l).rotateY(yaw).translate(q[0],y+h/2,q[1]);
const cylinder=(q,r,h,y)=>new THREE.CylinderGeometry(r,r,h,16).translate(q[0],y+h/2,q[1]);
const ring=(q,r,n=32)=>Array.from({length:n+1},(_,i)=>{const a=(i%n)*Math.PI*2/n;return [q[0]+r*Math.cos(a),q[1]+r*Math.sin(a)];});
function frame(rings){const r=rings[0];let d=[1,0],best=0;for(let i=1;i<r.length;i++){const x=r[i][0]-r[i-1][0],z=r[i][1]-r[i-1][1],l=Math.hypot(x,z);if(l>best){best=l;d=[x/l,z/l];}}const n=[-d[1],d[0]],u=r.map(p=>p[0]*d[0]+p[1]*d[1]),v=r.map(p=>p[0]*n[0]+p[1]*n[1]),a=Math.min(...u),b=Math.max(...u),c=Math.min(...v),e=Math.max(...v);return {d,n,q:at([0,0],d,n,(a+b)/2,(c+e)/2),length:b-a,width:e-c};}
function fitted(rings){const f=frame(rings);for(let scale=.95;scale>=.35;scale-=.05){const l=f.length*scale,w=f.width*scale;if(l<4||w<3)return null;const p=(u,v)=>at(f.q,f.d,f.n,u,v);let ok=true;for(let i=0;i<=10;i++)for(let j=0;j<=10;j++)if(!fits(p(l*(i/10-.5),w*(j/10-.5)),rings,.12))ok=false;if(ok)return {...f,l,w,p};}return null;}
export function landmarkArea(f,id,rings,y,batches,blocked,detailed){
 const {terrain,yardDetails}=batches,add=(m,g)=>yardDetails.add(m,g),mark=(path,w=.12)=>add('mark',stroke(path,w,y+.025));
 if(id==='area.track'){for(const r of rings){if(detailed)mark(r,.12);}return;}
 if(id==='water.pool'){for(const r of rings)terrain.add('prop.stone',stroke(r,.55,y+.012));if(detailed){const a=fitted(rings);if(a&&a.l>15&&a.w>6)for(let v=-a.w/2+2;v<a.w/2-1;v+=2.5)mark([a.p(-a.l/2,v),a.p(a.l/2,v)],.09);}return;}
 if(!detailed)return;
 if(['area.soccer','area.court','area.pitch'].includes(id)){const a=fitted(rings);if(!a)return;const {p,l,w,d}=a;mark([p(-l/2,-w/2),p(l/2,-w/2),p(l/2,w/2),p(-l/2,w/2),p(-l/2,-w/2)]);mark([p(0,-w/2),p(0,w/2)]);
 if(id==='area.soccer'){const radius=Math.min(9.15,w*.18,l*.13);mark(ring(a.q,radius));for(const sign of [-1,1]){const goal=Math.min(7.32,w*.3),depth=Math.min(16.5,l*.18),half=Math.min(20.16,w*.37);mark([p(sign*l/2,-half),p(sign*(l/2-depth),-half),p(sign*(l/2-depth),half),p(sign*l/2,half)]);const yaw=Math.atan2(-d[1],d[0]),g=p(sign*l/2,0);for(const v of [-goal/2,goal/2])add('prop.sport_goal',box(p(sign*l/2,v),.12,2.44,.12,y,yaw));add('prop.sport_goal',box(g,.12,.12,goal,y+2.32,yaw));}}
 else if(f.tags.sport==='tennis'||f.tags.sport==='volleyball'){const yaw=Math.atan2(-d[1],d[0]);add('prop.sport_goal',box(a.q,.055,1,w*.94,y,yaw));}else if(f.tags.sport==='basketball'){for(const sign of [-1,1]){const g=p(sign*l*.46,0);add('prop.sport_goal',box(g,.12,3,.12,y));add('prop.sport_goal',box(g,.12,.9,1.8,y+2.5,Math.atan2(-d[1],d[0])));}}return;}
 const settings={'area.cemetery':[3.1,160,1],'area.camp':[9,48,3],'area.sewage':[14,24,5],'area.market':[7,32,2.4]};if(!settings[id])return;
 const [step,limit,radius]=settings[id],a=frame(rings),yaw=Math.atan2(-a.d[1],a.d[0]);let count=0,attempt=0;
 for(let u=-a.length/2+step/2;u<a.length/2&&count<limit&&attempt<4000;u+=step)for(let v=-a.width/2+step/2;v<a.width/2&&count<limit&&attempt++<4000;v+=step){const q=at(a.q,a.d,a.n,u,v),seed=f.id+':'+u+':'+v;if(!fits(q,rings,radius)||blocked(q,radius))continue;count++;
 if(id==='area.cemetery'){add('prop.stone',box(q,.75,.13,1.65,y,yaw));add('prop.stone',box(at(q,a.d,a.n,0,-.66),.7,.8,.17,y+.13,yaw));}
 if(id==='area.camp'){if(f.tags.tourism==='caravan_site'||rand(seed)>.58){add('prop.caravan',box(q,5,2.1,2.2,y+.3,yaw));}else{const g=new THREE.CylinderGeometry(0,2.2,2,4,1).rotateY(yaw+Math.PI/4).translate(q[0],y+1,q[1]);add('prop.tent',g);}}
 if(id==='area.sewage'){add('prop.stone',cylinder(q,4.4,.65,y));add('prop.tank',cylinder(q,3.95,.06,y+.67));}
 if(id==='area.market'&&rand(seed)>.35){add('prop.stone',box(q,2.8,.85,1.8,y,yaw));for(const x of [-1,1])for(const z of [-1,1])add('prop.stone',box(at(q,a.d,a.n,x*1.25,z*.75),.08,1.5,.08,y+.85,yaw));add('prop.market_stall',box(q,3.1,.12,2.1,y+2.35,yaw));}
 }
}
export function landmarkTrack(f,batches,detailed){for(const line of lines(f.geometry)){const width=Math.max(2,Math.min(12,Number(f.tags.width)||((Number(f.tags.lanes)||6)*1.22)));batches.terrain.add('area.track',stroke(line,width,.157));if(detailed)for(let offset=-width/2+.1;offset<width/2;offset+=1.22)batches.yardDetails.add('mark',stroke(line,.08,.185,offset));}}
export function landmarkProp(f,id,batches,detailed){if(!detailed)return;const add=(m,g)=>batches.yardDetails.add(m,g);
 if(id==='prop.historic_wall'){for(const l of lines(f.geometry)){const h=Math.max(1,Math.min(15,Number(f.tags.height)||3));for(let i=1;i<l.length;i++){const a=l[i-1],b=l[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(len>.1)add(id,box([(a[0]+b[0])/2,(a[1]+b[1])/2],len,h,.8,.12,Math.atan2(a[1]-b[1],b[0]-a[0])));}}return;}
 if(!['prop.fountain','prop.statue'].includes(id))return;const ps=[...points(f.geometry),...polygons(f.geometry).map(r=>frame(r).q)];for(const q of ps){if(id==='prop.fountain'){add('prop.stone',cylinder(q,1.65,.45,.13));add(id,cylinder(q,1.4,.06,.6));add('prop.stone',cylinder(q,.18,.7,.66));add(id,cylinder(q,.06,.7,1.35));}else{add('prop.stone',box(q,1.25,.8,1.25,.13));add(id,cylinder(q,.26,1.2,.93));add(id,new THREE.IcosahedronGeometry(.22,0).translate(q[0],2.3,q[1]));}}}
