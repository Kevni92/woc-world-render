// Minimal synthetic geometry for unit tests only; not a demo or real-world dataset.
const rect=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
const feature=(id,tags,type,coordinates)=>({id,tags,geometry:{type,coordinates}});
export function testChunk(){return {version:1,id:'test-chunk',frameId:'test-frame-v1',features:[
 feature('building',{building:'house',height:'12'},'Polygon',[rect(20,20,40,36)]),
 feature('road',{highway:'primary',lit:'yes',sidewalk:'both'},'LineString',[[-200,0],[200,0]]),
 feature('forest',{landuse:'forest'},'Polygon',[rect(-180,50,-30,180),rect(-140,80,-100,120)]),
 feature('lake',{natural:'water',water:'lake'},'Polygon',[rect(60,60,170,170)]),
 feature('signal',{highway:'traffic_signals'},'Point',[10,4])
]};}
