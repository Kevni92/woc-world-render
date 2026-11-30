import type { Scene, Group } from 'three';
export type XZ = [number, number];
export type Geometry = {type:'Point';coordinates:XZ}|{type:'MultiPoint'|'LineString';coordinates:XZ[]}|{type:'MultiLineString'|'Polygon';coordinates:XZ[][]}|{type:'MultiPolygon';coordinates:XZ[][][]};
export interface WorldFeature {id:string;tags:Record<string,string>;geometry:Geometry}
export interface WorldChunk {version:1;id:string;frameId:string;features:WorldFeature[];context?:WorldFeature[]}
export interface RenderProfile {family:'road'|'building'|'area'|'tree'|'water'|'prop'|'transit';night:string;day:string;[key:string]:unknown}
export interface RenderConfig {version:1;units:'meters';fallback:'skip';theme:Record<string,number|string>;profiles:Record<string,RenderProfile>;roadGeometry?:Record<string,number>;rules:{profile:string;geometry:('point'|'line'|'polygon')[];match:Record<string,string|string[]>}[]}
export interface ChunkStats {features:number;classified:number;skipped:number;profiles:Record<string,number>;trees:number;lamps:number;buildings:number;crossings?:number;signals?:number;gardenPlants?:number;parkingMarkings?:number;parkingConnected?:number;parkingUnconnected?:number;playgrounds?:number;transitTracks?:number;busStops?:number;railStations?:number;railPlatforms?:number;railCrossings?:number}
export class WorldRenderer {
 constructor(scene:Scene,config:RenderConfig,options:{frameId:string;groundBounds?:[number,number,number,number]});
 readonly root:Group;
 setChunk(chunk:WorldChunk):ChunkStats;
 removeChunk(id:string):boolean;
 setNight(night:boolean):void;
 setVisualSettings(settings:{version:1;theme?:Record<string,string|number>;profiles?:Record<string,Record<string,string>>}):void;
 update(options:{spanM:number;focus?:XZ;seconds?:number;clouds?:boolean}):void;
 getStats():{chunks:number;features:number;details:({id:string}&ChunkStats)[]};
 dispose():void;
}
