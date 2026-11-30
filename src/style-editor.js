import {themeFields,visualDefaults,normalizeVisualSettings,SETTINGS_KEY} from './visual-settings.js';
const $=id=>document.getElementById(id);
const groups=[['basis','Grundfarben'],['terrain','Gelände'],['area','Landflächen'],['water','Gewässer'],['road','Straßen'],['transit','Nahverkehr'],['business','Gewerbe'],['markierungen','Markierungen'],['building','Gebäude'],['tree','Vegetation'],['prop','Infrastruktur'],['licht','Beleuchtung'],['effekte','Effekte'],['lod','LOD / Zoom']];
const names={"business.fire_station":"Feuerwache","business.police":"Polizeistation","business.doctor":"Arztpraxis","business.hospital":"Krankenhaus","business.bank":"Bank","business.warehouse":"Lagerhalle","business.industrial":"Industrieanlage","business.church":"Kirche","business.gym":"Fitnessstudio",'transit.track_overview':'Gleise · Übersichtslinie',"business.supermarket":"Supermarkt","business.clothing_store":"Bekleidungsgeschäft","business.car_dealer":"Autohaus","business.car_repair":"Autowerkstatt","business.gas_station":"Tankstelle","business.hardware_store":"Baumarkt","business.hairdresser":"Friseur","business.bar":"Bar / Kneipe","business.restaurant":"Restaurant",'transit.track':'Schienen','transit.ballast':'Schotterbett','transit.sleeper':'Schwellen','transit.platform':'Bahnsteige','transit.bus':'Bushaltestellen','transit.station':'Bahnhöfe','transit.fixture':'Wartehäuschen / Masten','transit.crossing':'Bahnübergänge','transit.warning':'Warnmarkierungen','transit.bus_station':'Busbahnhof','transit.position':'Halteposition (Daten)','area.farm':'Ackerflächen','area.urban':'Siedlung (Altprofil)','area.residential':'Wohngebiet / Gärten','area.commercial':'Gewerbe / Einzelhandel','area.industrial':'Industrie','area.railway':'Bahngelände','area.parking':'Parkplatz','area.parking_space':'Einzelstellplatz','area.playground':'Spielplatz','area.paved':'Befestigte Fußgängerfläche','tree.shrub':'Gartenbusch','prop.play_equipment':'Spielgeräte','prop.play_frame':'Spielgeräte · Gestell','area.grass':'Wiese / Gras','area.park':'Park','area.forest.conifer':'Nadelwald','area.forest.broadleaf':'Laubwald','area.forest.mixed':'Mischwald','area.orchard':'Obstplantage','area.scrub':'Buschland','area.wetland':'Feuchtgebiet','area.reedbed':'Schilf','area.marsh':'Sumpf','area.wet_meadow':'Feuchtwiese','area.bog':'Moor','area.mud':'Schlamm','area.allotments':'Kleingärten','area.beach':'Strand','area.bare':'Fels / Geröll','area.construction':'Baustelle / Brachland','area.vineyard':'Weinberg','water.sea':'Meer','water.lake':'See','water.river':'Fluss','road.arterial':'Hauptstraße','road.collector':'Verbindungsstraße','road.local':'Wohnstraße · gemeinsamer Asphalt','road.service':'Zufahrt','road.path':'Weg / Pfad','building.house':'Wohnhaus','building.apartments':'Mehrfamilienhaus','building.commercial':'Gewerbe','building.industrial':'Industrie','building.special':'Sondergebäude','building.generic':'Allgemeines Gebäude','tree.broadleaf':'Laubbaum','tree.conifer':'Nadelbaum','tree.palm':'Palme','prop.lamp':'Laternenmast','prop.signal':'Ampel','prop.crossing':'Zebrastreifen','prop.pier':'Steg','prop.coast':'Küstenlinie'};
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
export class StyleEditor {
 constructor(base,settings,onApply,onPreview){
  this.base=base;this.settings=normalizeVisualSettings(base,settings);this.onApply=onApply;this.onPreview=onPreview;this.group='area';
  this.panel=$('style-editor');this.fields=$('style-fields');this.status=$('style-status');this.nav=$('style-nav');
  for(const [id,label] of groups){const b=el('button',label);b.type='button';b.dataset.group=id;b.onclick=()=>this.select(id);this.nav.append(b);}
  $('open-style').onclick=()=>{this.panel.hidden=false;this.syncPreview();this.select(this.group);$('close-style').focus();};
  $('close-style').onclick=()=>{this.panel.hidden=true;$('open-style').focus();};
  this.panel.addEventListener('keydown',e=>{if(e.key==='Escape')$('close-style').click();});
  $('style-night').onclick=()=>{this.onPreview(true);this.syncPreview();};$('style-day').onclick=()=>{this.onPreview(false);this.syncPreview();};
  $('style-export').onclick=()=>this.download();$('style-import').onclick=()=>$('style-file').click();
  $('style-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>1024*1024)throw Error('Datei zu groß (max. 1 MB).');this.apply(JSON.parse(await file.text()));this.select(this.group);this.note('JSON importiert · lokal gespeichert.');}catch(err){this.note('Import abgelehnt: '+err.message,true);}finally{e.target.value='';}};
  $('style-reset').onclick=()=>{this.apply(visualDefaults(this.base));this.select(this.group);this.note('Standardwerte wiederhergestellt.');};
  this.select(this.group);this.syncPreview();
 }
 syncPreview(){const night=$('night').classList.contains('active');$('style-night').classList.toggle('active',night);$('style-day').classList.toggle('active',!night);}
 note(message,error=false){this.status.textContent=message;this.status.style.color=error?'#ffaaa6':'';}
 apply(candidate){const next=normalizeVisualSettings(this.base,candidate);this.onApply(next);this.settings=next;try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(next));this.note('Live angewendet · lokal gespeichert.');}catch{this.note('Live angewendet · Browserspeicher nicht verfügbar.');}return next;}
 change(section,id,key,value){const next=structuredClone(this.settings);if(section==='theme')next.theme[key]=value;else next.profiles[id][key]=value;try{this.apply(next);return true;}catch(e){this.note(e.message,true);return false;}}
 select(id){this.group=id;for(const b of this.nav.children)b.classList.toggle('active',b.dataset.group===id);this.fields.replaceChildren();
  if(['basis','terrain','licht','effekte','lod','markierungen'].includes(id)){for(const f of themeFields.filter(f=>f.group===id&&Object.hasOwn(this.settings.theme,f.key)))this.addRow(f.label,'theme',null,f.key,f);return;}
  for(const [key,p] of Object.entries(this.base.profiles)){if(p.family!==id||key==='prop.coast')continue;const head=el('h3',names[key]??key);head.title=key;this.fields.append(head);for(const [k,label] of [['night','Nacht'],['day','Tag'],['overviewNight','Fernzoom · Nacht'],['overviewDay','Fernzoom · Tag']])if(Object.hasOwn(this.settings.profiles[key],k)&&!(p.family==='road'&&key!=='road.local'&&key!=='road.path'&&['night','day'].includes(k)))this.addRow(key==='road.local'&&['night','day'].includes(k)?'Asphalt (alle Fahrbahnen) · '+label:['area.parking','area.parking_space'].includes(key)?'Fernzoom · '+label:label,'profiles',key,k,{type:'color'});}
 }
 addRow(label,section,id,key,field){
  const path=section==='theme'?'theme.'+key:'profiles.'+id+'.'+key;
  const value=()=>section==='theme'?this.settings.theme[key]:this.settings.profiles[id][key];
  const row=el('label',null,'style-row'),title=el('span',label),controls=el('span',null,'style-controls');row.append(title,controls);
  const primary=el('input'),entry=el('input');primary.dataset.setting=path;entry.dataset.value=path;primary.setAttribute('aria-label',(id?names[id]+' · ':'')+label);entry.setAttribute('aria-label',(id?names[id]+' · ':'')+label+' Wert');
  if(field.type==='color'){primary.type='color';entry.type='text';entry.maxLength=7;entry.spellcheck=false;}else{primary.type='range';entry.type='number';for(const e of [primary,entry]){e.min=field.min;e.max=field.max;e.step=field.step;}}
  primary.value=entry.value=value();controls.append(primary,entry);this.fields.append(row);
  const parse=x=>field.type==='color'?x:Number(x);
  const geometrySlider=['terrainScale','markWidthM','markDashM','markGapM'].includes(key);
  primary.oninput=()=>{if(geometrySlider){entry.value=primary.value;return;}if(this.change(section,id,key,parse(primary.value)))entry.value=value();};
  primary.onchange=()=>{if(geometrySlider)this.change(section,id,key,parse(primary.value));primary.value=entry.value=value();};
  entry.onchange=()=>{if(entry.value.trim()!=='')this.change(section,id,key,parse(entry.value.trim()));primary.value=entry.value=value();};
  entry.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();entry.blur();}});
 }
 download(){const blob=new Blob([JSON.stringify(this.settings,null,2)+'\n'],{type:'application/json'});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='woc-visual-settings.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);this.note('Visuelle Einstellungen exportiert.');}
}
