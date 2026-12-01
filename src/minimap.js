import {visibleWater} from './water-layout.js';
import {roadRank,grade,minorRoad} from './road-layout.js';
import {classify,roadStyle} from './classifier.js';
import {paintChunkDebug} from './chunk-debug.js';
import {OVERVIEW_TEXTURE_SIZE,geometryBounds,boundsOverlap,atlasWindow} from './overview-atlas.js';

// All map coordinates share the world frame: x east, z south. No WebGL or network needed.
export function fitMinimap(bounds,width,height,padding=6){
 const [x,z,X,Z]=bounds;
 if(!(X>x&&Z>z&&width>2*padding&&height>2*padding))throw Error('Invalid minimap bounds');
 const scale=Math.min((width-2*padding)/(X-x),(height-2*padding)/(Z-z));
 const w=(X-x)*scale,h=(Z-z)*scale,left=(width-w)/2,top=(height-h)/2;
 return {scale,left,top,width:w,height:h,toPixel:([a,b])=>[left+(a-x)*scale,top+(b-z)*scale],toWorld:([u,v])=>[Math.max(x,Math.min(X,x+(u-left)/scale)),Math.max(z,Math.min(Z,z+(v-top)/scale))]};
}
const rings=g=>g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
const lines=g=>g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
const order=p=>p.id==='water.sea'?0:['area.urban','area.residential','area.commercial','area.industrial','area.railway'].includes(p.id)?1:['area.parking','area.parking_space','area.playground','area.paved'].includes(p.id)?2.5:p.family==='area'?2:p.family==='water'?3:p.family==='road'?4:p.family==='building'?5:6;
export class Minimap {
 constructor(canvas,config,bounds,chunks,onFocus){
  this.canvas=canvas;this.config=config;this.bounds=bounds;this.onFocus=onFocus;this.night=true;this.focus=[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];this.corners=[];
  this.features=chunks.flatMap(c=>c.features.map(f=>({f,p:classify(f,config)}))).filter(({f,p})=>p&&(p.family!=='water'||visibleWater(f.tags))&&(rings(f.geometry).length||lines(f.geometry).length)&&['area','water','road','building','transit'].includes(p.family)||p?.id==='prop.pier').sort((a,b)=>order(a.p)-order(b.p)||(Number(a.p.id==='area.parking_space')-Number(b.p.id==='area.parking_space'))||(a.p.family==='road'&&b.p.family==='road'?grade(a.f.tags)-grade(b.f.tags)||roadRank(a.f.tags)-roadRank(b.f.tags):0));
  for(const entry of this.features)entry.bounds=geometryBounds(entry.f.geometry);
  this.cache=document.createElement('canvas');this.baseRevision=0;this.parentRevision=0;this.coveredOwners=null;this.terrainOverviewCache=null;this.ctx=canvas.getContext('2d');this.base=this.cache.getContext('2d');
  this.move=e=>{if(this.pointer!==e.pointerId||!this.fit)return;const r=canvas.getBoundingClientRect();this.onFocus(this.fit.toWorld([(e.clientX-r.left)*this.width/r.width,(e.clientY-r.top)*this.height/r.height]));};
  this.down=e=>{if(e.button!==0)return;this.pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);this.move(e);};
  this.up=e=>{if(e.pointerId===this.pointer)this.pointer=null;};
  this.key=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;e.preventDefault();this.onFocus([this.focus[0]+d[0]*(bounds[2]-bounds[0])*.06,this.focus[1]+d[1]*(bounds[3]-bounds[1])*.06]);};
  canvas.addEventListener('pointerdown',this.down);canvas.addEventListener('pointermove',this.move);canvas.addEventListener('pointerup',this.up);canvas.addEventListener('pointercancel',this.up);canvas.addEventListener('lostpointercapture',this.up);canvas.addEventListener('keydown',this.key);
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(canvas);this.resize();
 }
 resize(){const w=this.canvas.clientWidth,h=this.canvas.clientHeight,dpr=Math.min(globalThis.devicePixelRatio||1,2);if(w<20||h<20||w===this.width&&h===this.height&&dpr===this.dpr)return;this.width=w;this.height=h;this.dpr=dpr;this.canvas.width=this.cache.width=Math.round(w*dpr);this.canvas.height=this.cache.height=Math.round(h*dpr);this.fit=fitMinimap(this.bounds,w,h);this.rebuild();}
 setVisualConfig(config){this.config=config;if(this.fit)this.rebuild();}
 setNight(night){if(this.night===night)return;this.night=night;if(this.fit)this.rebuild();}
 trace(ctx,path,closed=false,fit=this.fit){for(let i=0;i<path.length;i++){const [x,y]=fit.toPixel(path[i]);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}if(closed)ctx.closePath();}
 rebuild(){this.drawBase(this.base,this.fit,this.width,this.height,this.dpr);this.baseRevision++;if(this.terrainOverviewCache)this.rebuildParentOverview();this.lastKey=null;this.paint();}
 setParentCoverage(covered,view=this.bounds){const local=atlasWindow(this.bounds,view,this.atlasBounds),regionKey=local.join(',');if(regionKey!==this.atlasKey){this.atlasBounds=local;this.atlasKey=regionKey;this.atlasFeatures=this.features.filter(e=>boundsOverlap(e.bounds,local));this.atlasOwners=new Set(this.atlasFeatures.map(e=>e.f.ownerChunkId));}const owners=[...covered].filter(id=>this.atlasOwners.has(id)).sort(),key=regionKey+':'+owners.join(',');if(this.parentKey===key&&this.terrainOverviewCache)return false;this.parentKey=key;this.coveredOwners=new Set(owners);if(!this.terrainOverviewCache){this.terrainOverviewCache=document.createElement('canvas');this.terrainOverviewCache.width=this.terrainOverviewCache.height=OVERVIEW_TEXTURE_SIZE;}this.terrainOverviewFit=fitMinimap(local,this.terrainOverviewCache.width,this.terrainOverviewCache.height,0);this.rebuildParentOverview();return true;}
 rebuildParentOverview(){const canvas=this.terrainOverviewCache;this.drawBase(canvas.getContext('2d'),this.terrainOverviewFit,canvas.width,canvas.height,1,this.coveredOwners,this.atlasFeatures);this.parentRevision++;}
 drawBase(c,f,w,h,dpr,covered=null,features=this.features){const t=this.config.theme;c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle=this.night?t.backgroundNight:t.backgroundDay;c.fillRect(0,0,w,h);c.save();c.beginPath();c.rect(f.left,f.top,f.width,f.height);c.clip();c.fillStyle=this.night?t.groundNight:t.groundDay;c.fillRect(f.left,f.top,f.width,f.height);
  for(const {f:feature,p:original} of features){if(covered?.has(feature.ownerChunkId))continue;const p={...this.config.profiles[original.id],id:original.id};if(p.family==='transit'&&(grade(feature.tags)<0||feature.tags.tunnel&&feature.tags.tunnel!=='no'||feature.tags.disused==='yes'||feature.tags.abandoned==='yes'))continue;const g=feature.geometry,color=this.night?p.night:p.day;c.fillStyle=color;c.strokeStyle=color;c.lineJoin=c.lineCap='round';for(const polygon of rings(g)){c.beginPath();for(const ring of polygon)this.trace(c,ring,true,f);c.fill('evenodd');}
   if(p.family==='road'){if(feature.tags.tunnel&&feature.tags.tunnel!=='no'||grade(feature.tags)<0||minorRoad(feature.tags))continue;const road=roadStyle(feature.tags,p);c.strokeStyle=(this.night?p.overviewNight:p.overviewDay)??color;c.lineWidth=Math.max(p.id==='road.arterial'?1.1:p.id==='road.collector'?.75:.3,road.widthM*f.scale);}else c.lineWidth=Math.max(.6,(p.widthM||2)*f.scale);
   for(const line of lines(g)){c.beginPath();this.trace(c,line,false,f);c.stroke();}
  }c.restore();
 }
 setChunkDebug(rows){const key=rows?JSON.stringify(rows.map(r=>[r.id,r.color,r.stroke,r.selection])):null;if(this.debugKey===key)return;this.debugKey=key;this.debugRows=rows;this.canvas.dataset.debugChunks=String(rows?.length??0);this.lastKey=null;this.paint();}
 update(focus,corners){this.focus=focus;this.corners=corners;this.paint();}
 paint(){if(!this.fit)return;const key=JSON.stringify([this.focus,...this.corners].map(q=>this.fit.toPixel(q).map(v=>Math.round(v*4))));if(this.lastKey===key)return;this.lastKey=key;const c=this.ctx,f=this.fit;c.setTransform(1,0,0,1,0,0);c.drawImage(this.cache,0,0);c.setTransform(this.dpr,0,0,this.dpr,0,0);c.save();c.beginPath();c.rect(f.left,f.top,f.width,f.height);c.clip();if(this.debugRows)paintChunkDebug(c,this.debugRows,q=>f.toPixel(q),{width:this.width,height:this.height});if(this.corners.length===4){c.beginPath();this.trace(c,this.corners,true);c.fillStyle='rgba(105,223,236,.13)';c.fill();c.lineWidth=1.4;c.strokeStyle='#69dfec';c.stroke();}const [x,y]=f.toPixel(this.focus);c.beginPath();c.arc(x,y,3.2,0,Math.PI*2);c.fillStyle='#e9faff';c.fill();c.strokeStyle='#071725';c.lineWidth=1;c.stroke();c.restore();this.canvas.dataset.focus=this.focus.map(v=>v.toFixed(1)).join(',');
 }
 dispose(){this.observer.disconnect();const c=this.canvas;for(const [name,fn] of [['pointerdown',this.down],['pointermove',this.move],['pointerup',this.up],['pointercancel',this.up],['lostpointercapture',this.up],['keydown',this.key]])c.removeEventListener(name,fn);}
}
