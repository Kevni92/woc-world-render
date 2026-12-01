// Versioned visual-only settings. Geometry, OSM rules and chunk ownership are not editable here.
export const SETTINGS_KEY='woc-world-render.visual.v1';
const color=(key,label,group)=>({key,label,group,type:'color'});
const num=(key,label,group,min,max,step,fallback)=>({key,label,group,type:'number',min,max,step,fallback});
export const themeFields=[
 num('lodBodySpanM','LOD 1 · einfache 3D-Gebäude bis (m)','lod',100,5000,50,1000),num('lodDetailSpanM','LOD 2 · detaillierte Gebäude bis (m)','lod',65,4950,5,300),
 num('terrainScale','Höhenintensität (1 = 100 %)','terrain',0,3,.05,.5),
 ...[['background','Hintergrund'],['ground','Grundboden'],['sidewalk','Gehweg'],['curb','Bordstein'],['window','Fenster'],['coastOuter','Küstensaum außen'],['coastInner','Küstensaum innen']].flatMap(([k,l])=>[color(k+'Night',l+' · Nacht','basis'),color(k+'Day',l+' · Tag','basis')]),
 ...[['skyLight','Himmelslicht'],['groundLight','Bodenlicht'],['sunLight','Sonnenlicht']].flatMap(([k,l])=>[color(k+'Night',l+' · Nacht','licht'),color(k+'Day',l+' · Tag','licht')]),
 color('lampColor','Lampenfarbe','licht'),color('markNight','Fahrbahnmarkierung · Nacht','markierungen'),color('markDay','Fahrbahnmarkierung · Tag','markierungen'),
 num('markWidthM','Strichbreite (m)','markierungen',.06,.3,.01,.12),num('markDashM','Strichlänge (m)','markierungen',1,8,.25,3),num('markGapM','Strichabstand (m)','markierungen',1,15,.25,6),
 num('skyIntensityNight','Himmelslicht · Nacht','licht',0,4,.05,1.65),num('skyIntensityDay','Himmelslicht · Tag','licht',0,4,.05,2.3),
 num('sunIntensityNight','Sonnenlicht · Nacht','licht',0,5,.05,2),num('sunIntensityDay','Sonnenlicht · Tag','licht',0,5,.05,2.55),
 num('exposureNight','Belichtung · Nacht','licht',.2,2.5,.05,1.12),num('exposureDay','Belichtung · Tag','licht',.2,2.5,.05,1.12),
 num('lampEmission','Lampen-Leuchtkraft','effekte',0,4,.05,1.5),num('windowEmission','Fenster-Leuchtkraft','effekte',0,4,.05,1.2),num('lightPoolOpacity','Lichtinseln · Deckkraft','effekte',0,.8,.01,.31),
 num('bloomStrength','Bloom · Stärke','effekte',0,2,.01,.4),num('bloomRadius','Bloom · Radius','effekte',0,1,.01,.6),num('bloomThreshold','Bloom · Schwelle','effekte',0,2,.01,.88),
 num('cloudOpacityNight','Wolken · Nacht','effekte',0,.65,.01,.13),num('cloudOpacityDay','Wolken · Tag','effekte',0,.65,.01,.22),
 ...[['treeSpanM','Bäume'],['windowSpanM','Fenster'],['lampSpanM','Laternen'],['signalSpanM','Ampeln'],['crossingSpanM','Zebrastreifen'],['markingSpanM','Straßenmarkierungen'],['fullHeightSpanM','Gebäude · volle Höhe'],['flatSpanM','Gebäude · flach'],['roadOverviewStartM','Straßen · Farbwechsel ab'],['roadOverviewFullM','Straßen · Übersicht ab'],['cloudStartM','Wolken · ab'],['cloudFullM','Wolken · voll']].map(([k,l])=>num(k,l+' (m)','lod',50,20000,50)),
 color('buildingOverviewNight','Gebäude · Fernsicht Nacht','basis'),color('buildingOverviewDay','Gebäude · Fernsicht Tag','basis'),num('buildingOverviewStartM','Gebäude · Fernfarbe ab (m)','lod',50,20000,50,500),num('buildingOverviewFullM','Gebäude · Fernfarbe voll (m)','lod',50,20000,50,2200),num('buildingDetailSpanM','Gebäude · Fassadendetails (m)','lod',50,20000,50,300),num('roofDetailSpanM','Gebäude · Dachdetails (m)','lod',50,20000,50,350),num('businessIconMaxSpanM','Gewerbe · Icons bis (m)','lod',50,30000,50,20000),
 num('businessSignSpanM','Gewerbe · Fassadenschilder (m)','lod',50,20000,50,250),num('businessMarkerSpanM','Gewerbe · mittlere Zoomstufe (m)','lod',50,20000,50,600),num('businessOverviewSpanM','Gewerbe · Gebäudeselektion bis (m)','lod',50,20000,50,1500),num('businessSignEmission','Gewerbe · Nachtleuchten','effekte',0,1,.01,.22),
 num('businessRoofTint','Gewerbe · Dachfarbton','effekte',0,.4,.01,.13),num('businessRoofGlow','Gewerbe · Dach-Hover-Glow','effekte',0,2,.05,.8),num('businessRoofFadeInMs','Gewerbe · Glow einblenden (ms)','effekte',50,2000,10,220),num('businessRoofFadeOutMs','Gewerbe · Glow ausblenden (ms)','effekte',50,2000,10,320),
 num('transitRailOverviewSpanM','Gleise · Übersicht ab (m)','lod',50,20000,50,450),num('transitRailOverviewWidthPx','Gleise · Übersichtslinie (px)','lod',1,5,.25,2),num('transitStopMarkerSpanM','Bushaltestellen · Symbole (m)','lod',50,20000,50,3200),num('transitStationMarkerSpanM','Bahnhof · Symbole (m)','lod',50,20000,50,15000),num('transitCrossingMarkerSpanM','Bahnübergang · Symbole (m)','lod',50,20000,50,900),
 num('transitDetailSpanM','Nahverkehr · Details (m)','lod',50,20000,50,650),num('transitStopSpanM','Bushaltestellen (m)','lod',50,20000,50,1600),num('transitStationSpanM','Bahnhöfe (m)','lod',50,20000,50,5000),
 num('yardDetailSpanM','Parkplatz- / Spielplatzdetails (m)','lod',50,20000,50,550),num('poolSpanM','Lichtinseln (m)','lod',50,20000,50,2200),num('minorRoadSpanM','Kleine Wege / Zufahrten (m)','lod',50,20000,50,1800)
];
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const has=(x,k)=>Object.hasOwn(x,k);
const hex=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
const profileKeys=p=>p.family==='road'?['night','day','overviewNight','overviewDay']:['night','day'];
export function visualDefaults(config){
 const theme={};for(const f of themeFields){if(['lodBodySpanM','lodDetailSpanM'].includes(f.key)&&config.geometryLod?.spanMode!=='world')continue;const v=(f.key==='lodBodySpanM'?config.geometryLod?.coarseSpanM:f.key==='lodDetailSpanM'?config.geometryLod?.fullSpanM:undefined)??config.theme[f.key]??(f.key==='terrainScale'?config.terrainScale:undefined)??f.fallback;if(v!==undefined)theme[f.key]=v;}
 const profiles={};for(const [id,p] of Object.entries(config.profiles)){profiles[id]={};for(const k of profileKeys(p))profiles[id][k]=p[k]??p[k==='overviewNight'?'night':'day'];}
 return {version:1,theme,profiles};
}
function checkKeys(obj,allowed,label){if(!plain(obj))throw Error(label+' muss ein Objekt sein.');for(const k of Object.keys(obj))if(!allowed.includes(k))throw Error(label+': unbekanntes Feld '+k);}
export function normalizeVisualSettings(config,input){
 const result=visualDefaults(config);checkKeys(input,['version','theme','profiles'],'Einstellungen');if(input.version!==1)throw Error('Nicht unterstützte Einstellungs-Version.');
 const theme=input.theme??{},legacy=['forestDetailSpanM','forestCrownSpanM','forestClusterSpanM'];checkKeys(theme,[...Object.keys(result.theme),...legacy],'Theme');
 for(const [k,v] of Object.entries(theme)){if(legacy.includes(k))continue;const f=themeFields.find(x=>x.key===k);if(f.type==='color'?!hex(v):typeof v!=='number'||!Number.isFinite(v)||v<f.min||v>f.max)throw Error('Ungültiger Wert: '+k);result.theme[k]=f.type==='color'?v.toLowerCase():v;}
 const profiles=input.profiles??{};checkKeys(profiles,Object.keys(result.profiles),'Profile');
 for(const [id,p] of Object.entries(profiles)){checkKeys(p,Object.keys(result.profiles[id]),id);for(const [k,v] of Object.entries(p)){if(!hex(v))throw Error('Ungültige Farbe: '+id+'.'+k);result.profiles[id][k]=v.toLowerCase();}}
 for(const [a,b] of [['fullHeightSpanM','flatSpanM'],['roadOverviewStartM','roadOverviewFullM'],['cloudStartM','cloudFullM'],['businessSignSpanM','businessMarkerSpanM'],['businessMarkerSpanM','businessOverviewSpanM'],['buildingOverviewStartM','buildingOverviewFullM']])if(result.theme[a]>=result.theme[b])throw Error(a+' muss kleiner sein als '+b+'.');
 if(result.theme.lodBodySpanM!==undefined&&result.theme.lodDetailSpanM>=result.theme.lodBodySpanM)throw Error('LOD 2 muss kleiner als LOD 1 sein.');
 return result;
}
export function applyVisualSettings(config,input){const s=normalizeVisualSettings(config,input);const next={...config,theme:{...config.theme,...s.theme},profiles:{}};if(config.geometryLod?.spanMode==='world'){next.geometryLod={...config.geometryLod,overviewSpanM:s.theme.lodBodySpanM,coarseSpanM:s.theme.lodBodySpanM,fullSpanM:s.theme.lodDetailSpanM};}for(const [id,p] of Object.entries(config.profiles))next.profiles[id]={...p,...s.profiles[id]};return next;}
