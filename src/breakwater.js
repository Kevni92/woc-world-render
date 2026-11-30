// Adapts the frozen V2 fixture; its invented tags are not real OSM observations.
import {land,coast,greens,roads,buildings,surfaces,piers} from '../world.js';
import {naturalCoast,roundPolygon,crossingPlans} from '../details.js';
const ring=r=>[...r,r[0]];
const feature=(id,tags,type,coordinates)=>({id,tags,geometry:{type,coordinates}});
const poly=(id,tags,r)=>feature(id,tags,'Polygon',[ring(r)]);
export function breakwaterChunk(){
 const rounded=naturalCoast(coast,surfaces.filter(s=>s[0]==='beach').map(s=>s[1]));
 const c=rounded.coast,features=[];
 // Coast follows the frozen north-to-south shoreline; artificial rectangle is only demo framing.
 features.push(poly('fixture:sea',{'woc:surface':'sea'},[...c,[c.at(-1)[0],1100],[1400,1100],[1400,-1100],[c[0][0],-1100]]));features.push(feature('fixture:coast',{natural:'coastline'},'LineString',c));
 greens.forEach((p,i)=>features.push(poly('fixture:green:'+i,{leisure:'park'},roundPolygon(p,10))));
 surfaces.forEach(([type,p],i)=>features.push(poly('fixture:surface:'+i,type==='grass'?{landuse:'grass'}:type==='beach'?{natural:'beach'}:{landuse:'commercial'},type==='beach'?rounded.beach(p):type==='grass'?roundPolygon(p,7):p)));
 roads.forEach(([id,w,major,path])=>features.push(feature('fixture:road:'+id,{highway:major?'primary':'residential',lit:'yes',width:String(w-(major?4.1:3.1)),sidewalk:'both'},'LineString',path)));
 buildings.forEach(b=>features.push(poly('fixture:building:'+b.id,{building:b.p==='residential'?'apartments':b.p==='warehouse'?'warehouse':'commercial',height:String(b.h),'roof:shape':b.p==='residential'?'gabled':'flat'},b.poly)));
 piers.forEach(([p],i)=>features.push(poly('fixture:pier:'+i,{man_made:'pier'},p)));
 crossingPlans(roads,buildings,land).forEach((v,i)=>features.push(feature('fixture:crossing:'+i,{highway:'crossing','crossing:markings':'zebra'},'Point',v.p)));
 for(const [i,v] of crossingPlans(roads,buildings,land).entries())if(i%4===0)features.push(feature('fixture:signal:'+i,{highway:'traffic_signals'},'Point',v.p));
 return {version:1,id:'breakwater',frameId:'breakwater-local-v1',features};
}
