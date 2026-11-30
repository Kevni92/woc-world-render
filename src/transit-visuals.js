// Camera-independent infrastructure assets; overview lines use screen-space thickness.
import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
const kinds=['bus','station','bus_station','crossing'];
const glyph={
 bus:['10001','10001','11111','10001','10001'],
 station:['01110','10001','11111','10001','01110','01010','10001'],
 bus_station:['11110','10001','11110','10001','11110'],
 crossing:['10001','01010','00100','01010','10001']
};
function icon(kind){const n=32,data=new Uint8Array(n*n*4),g=glyph[kind],h=g.length*3,w=15;for(let y=0;y<n;y++)for(let x=0;x<n;x++){const d=Math.hypot(x-15.5,y-15.5),i=(y*n+x)*4;let c=d>13.3?255:37;const gx=Math.floor((x-(n-w)/2)/3),gy=Math.floor((n-1-y-(n-h)/2)/3);if(g[gy]?.[gx]==='1')c=255;data[i]=data[i+1]=data[i+2]=c;data[i+3]=Math.round(Math.max(0,Math.min(1,15.2-d))*255);}const t=new THREE.DataTexture(data,n,n);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;}
export function createTransitAssets(config){const rail=new LineMaterial({color:'#a7b3b0',linewidth:2,worldUnits:false,depthWrite:false,toneMapped:false});const markers={};for(const kind of kinds){const map=icon(kind);markers[kind]=new THREE.SpriteMaterial({map,color:'#a7b3b0',transparent:true,depthTest:false,depthWrite:false,toneMapped:false});}return {rail,markers};}
export function updateTransitAssets(a,config,night){const key=night?'night':'day';a.rail.color.set(config.profiles['transit.track_overview']?.[key]??(night?'#a7b3b0':'#53666a'));a.rail.linewidth=config.theme.transitRailOverviewWidthPx??2;for(const [kind,m] of Object.entries(a.markers)){m.color.set(config.profiles['transit.'+kind]?.[key]??'#a7b3b0');}}
export function disposeTransitAssets(a){a.rail.dispose();for(const m of Object.values(a.markers)){m.map.dispose();m.dispose();}}
export function transitOverview(lines,group,assets,terrain=null){if(!lines.length)return;const data=[];for(const {line,y} of lines)for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i];if(Math.hypot(a[0]-b[0],a[1]-b[1])<.001)continue;const n=terrain?Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/(terrain.step/2))):1;for(let j=0;j<n;j++){for(const k of [j,j+1]){const x=a[0]+(b[0]-a[0])*k/n,z=a[1]+(b[1]-a[1])*k/n;data.push(x,y+(terrain?.height(x,z)??0),z);}}}if(!data.length)return;const geom=new LineSegmentsGeometry();geom.setPositions(data);const mesh=new LineSegments2(geom,assets.rail);mesh.computeLineDistances();mesh.renderOrder=5;group.add(mesh);}
export function createTransitMarkers(locations,group,assets){return locations.map(location=>{const sprite=new THREE.Sprite(assets.markers[location.kind]);sprite.position.set(location.position[0],location.kind==='station'?8:4,location.position[1]);sprite.renderOrder=1000;sprite.userData.transitId=location.id;group.add(sprite);return {location,sprite};});}
export function applyTransitLod(entries,groups,theme,span){const overview=span>=(theme.transitRailOverviewSpanM??450);groups.railOverview.visible=overview;groups.rail.visible=!overview;groups.railDetails.visible=!overview&&span<(theme.transitDetailSpanM??650);for(const {location,sprite} of entries){const station=['station','bus_station'].includes(location.kind),cross=location.kind==='crossing';sprite.visible=span<(station?(theme.transitStationMarkerSpanM??15000):cross?(theme.transitCrossingMarkerSpanM??900):(theme.transitStopMarkerSpanM??3200));const w=Math.max(station?4:2.2,span*(station?.023:cross?.012:.017));sprite.scale.set(w,w,1);}}
