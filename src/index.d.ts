import type { Scene, Group, Raycaster, OrthographicCamera } from 'three';
export type XZ = [number, number];
export type Geometry = {type:'Point';coordinates:XZ}|{type:'MultiPoint'|'LineString';coordinates:XZ[]}|{type:'MultiLineString'|'Polygon';coordinates:XZ[][]}|{type:'MultiPolygon';coordinates:XZ[][][]};
export interface TerrainTile {version:1;frameId:string;id:string;ix:number;iz:number;samplesDm:number[]}
export interface TerrainManifest {version:1;frameId:string;stepM:number;cellsPerTile:number;referenceM:number;tiles:{id:string;ix:number;iz:number}[]}
export class TerrainField {constructor(manifest:TerrainManifest,options:{frameId:string;scale?:number});setTile(tile:TerrainTile):this;tileIds(chunk:WorldChunk,pad?:number):Set<string>;requiredTiles(chunk:WorldChunk):Set<string>;hasCoverage(x:number,z:number):boolean;removeTile(id:string):boolean;setScale(scale:number):void;height(x:number,z:number,scale?:number):number;}
export function loadTerrain(base:string|URL,frameId:string,scale?:number,fetcher?:typeof fetch):Promise<TerrainField>;
export interface WorldFeature {id:string;tags:Record<string,string>;geometry:Geometry}
export interface WorldChunk {version:1;id:string;frameId:string;features:WorldFeature[];context?:WorldFeature[]}
export interface RenderProfile {family:'road'|'building'|'area'|'tree'|'water'|'prop'|'transit'|'business';night:string;day:string;[key:string]:unknown}
export interface RenderConfig {version:1;units:'meters';fallback:'skip';theme:Record<string,number|string>;profiles:Record<string,RenderProfile>;roadGeometry?:Record<string,number>;forestGeometry?:{spacingM?:number;maxTreesPerChunk?:number;cellSizeM?:number};geometryLod?:{overviewSpanM?:number;coarseSpanM?:number;fullSpanM?:number};roofDetails?:{windowChance?:number;chimneyChance?:number;residentialPvChance?:number;industrialPvChance?:number;parapetHeightM?:number;parapetWidthM?:number};buildingGeometry?:{seed:string;contextRadiusM:number;archetypes?:Record<string,{levels:[number,number];storeyM:number;roofs:('flat'|'gabled'|'hipped'|'skillion')[]}>};rules:{profile:string;geometry:('point'|'line'|'polygon')[];match:Record<string,string|string[]>}[]}
export interface ChunkStats {compileMs?:number;mountMs?:number;bridges?:number;features:number;classified:number;skipped:number;profiles:Record<string,number>;trees:number;forestTrees?:number;lamps:number;buildings:number;buildingArchetypes?:Record<string,number>;buildingRoofs?:Record<string,number>;buildingDetails?:number;roofSegments?:number;roofDetails?:number;solarGroups?:number;solarModules?:number;crossings?:number;signals?:number;gardenPlants?:number;parkingMarkings?:number;parkingConnected?:number;parkingUnconnected?:number;playgrounds?:number;transitTracks?:number;busStops?:number;railStations?:number;railPlatforms?:number;railCrossings?:number;transitMarkers?:number;businesses?:number;businessSigns?:number;businessTypes?:Record<string,number>}
export interface BusinessInfo {id:string;type:string;label:string;signText:string;name:string;brand:string|null;tags:Record<string,string>;position:XZ;displayPosition:XZ;buildingId:string|null;roofPosition:XZ;roofRings:XZ[][]|null;buildingHeight:number;sign:{position:XZ;direction:XZ;normal:XZ;width:number;height:number;y:number;facade:string}|null;overview:boolean;source:'osm';classificationBasis?:'function'|'building'}
export type MapMarkerMember=(BusinessInfo & {kind:'business'})|{id:string;kind:'transit';transitKind:'bus'|'station'|'bus_station'|'crossing';name:string;label:string;position:XZ};
export interface MapMarker {count:number;position:XZ;members:MapMarkerMember[]}
export const SCHEMA_VERSION:1;
export const COMPILER_VERSION:'1.3.0';
export type Bounds3=[number,number,number,number,number,number];
export interface CompiledAttribute {array:Float32Array;itemSize:number;normalized:boolean}
export interface CompiledGeometry {attributes:Record<string,CompiledAttribute>;index:Uint16Array|Uint32Array|null;bounds:Bounds3}
export type CompiledEntry = {kind:'mesh';material:string;geometry:CompiledGeometry;featureRanges?:{id?:string;start:number;end:number}[];bounds:Bounds3;castShadow:boolean;receiveShadow:boolean;renderOrder:number}|{kind:'instances';primitive:'box'|'ramp'|'trunk'|'cone'|'ico1'|'ico0'|'cylinder'|'plane'|'sphere';material:string;matrices:Float32Array;elevations:Float32Array|null;bounds:Bounds3;castShadow:boolean;receiveShadow:boolean;renderOrder:number}|{kind:'rail';positions:Float32Array;baseY:Float32Array|null;rawY:Float32Array|null;bounds:Bounds3};
export interface CompiledChunk {schemaVersion:1;compilerVersion:'1.5.0';chunkId:string;frameId:string;geometryConfigHash:string;terrainRevision:string;dataRevision:string;quality:'coarse'|'medium'|'full';separateBuildingDetails?:true;reuseBuildingBodies?:true;detailCellId?:string;groups:Record<string,CompiledEntry[]>;bounds:Bounds3|null;stats:ChunkStats;ids:string[];source:WorldChunk;terrainDependencies:string[];businesses:BusinessInfo[];businessTerrain:number[];transitLocations:{id:string;kind:'bus'|'station'|'bus_station'|'crossing';name:string;position:XZ}[];transitHeights:number[];markers:{kind:'business'|'transit';id:string;material:string;position:[number,number,number]}[]}
export function compileChunk(chunk:WorldChunk,config:RenderConfig,options?:{terrain?:TerrainField|null;quality?:'coarse'|'medium'|'full';signal?:AbortSignal;checkpoint?:(stage:string)=>void;separateBuildingDetails?:boolean;reuseBuildingBodies?:boolean}):CompiledChunk;
export function validateCompiledChunk(payload:unknown,options?:{maxBytes?:number;materialRoles?:Set<string>|null}):CompiledChunk;
export function transferList(payload:CompiledChunk):ArrayBuffer[];
export class WorldRenderer {
 constructor(scene:Scene,config:RenderConfig,options:{frameId:string;groundBounds?:[number,number,number,number];terrain?:TerrainField});
 readonly root:Group;
 heightAt(x:number,z:number):number;
 setGlobalCatalog(catalog:{version:1;frameId:string;businesses:(BusinessInfo&{chunkId:string})[];transit:{chunkId:string;id:string;kind:'bus'|'station'|'bus_station'|'crossing';name:string;position:XZ}[]}):void;
 setTerrainTile(tile:TerrainTile):void;
 removeTerrainTile(id:string):boolean;
 setChunk(chunk:WorldChunk,options?:{deferRefresh?:boolean;quality?:'coarse'|'medium'|'full';separateBuildingDetails?:boolean}):ChunkStats;
 mountCompiledChunk(payload:CompiledChunk,options?:{deferRefresh?:boolean}):ChunkStats;
 refreshBusinesses():void;
 removeChunk(id:string,options?:{deferRefresh?:boolean}):boolean;
 setNight(night:boolean):void;
 setVisualSettings(settings:{version:1;theme?:Record<string,string|number>;profiles?:Record<string,Record<string,string>>},options?:{deferMarkings?:boolean}):void;
 update(options:{spanM:number;focus?:XZ;seconds?:number;clouds?:boolean;viewportHeight?:number;viewportWidth?:number;camera?:OrthographicCamera;shadowCamera?:OrthographicCamera|null;markerUpdateIntervalMs?:number}):void;
 chunkCost(id:string):{cpu:number;gpu:number};terrainCost():{cpu:number;gpu:number};setBudgetPressure(value:boolean):void;setTerrainOverviewTexture(texture:import('three').Texture):void;withMainPass<T>(render:()=>T):T;residencyStats():{resident:number;visible:number;markerVisible:number;shadowOnly:number;culled:number;terrainResident:number;terrainVisible:number;estimatedGpuBufferBytes:number;estimatedCpuBufferBytes:number;owners:number;markerCache:number;evictions:number};
 getTransitLocations():{id:string;kind:'bus'|'station'|'bus_station'|'crossing';name:string;position:XZ}[];
 getBusinesses():BusinessInfo[];
 setBusinessFilter(type?:string|null):void;
 setBusinessHover(id?:string|null):void;
 setTransitFilter(kind?:'all'|'off'|'bus'|'station'|'bus_station'|'crossing'|null):void;
 getMapMarkers():MapMarker[];
 pickMapMarker(raycaster:Raycaster):MapMarker|null;
 pickBusiness(raycaster:Raycaster):BusinessInfo|null;
 getStats():{chunks:number;features:number;details:({id:string}&ChunkStats)[]};
 dispose():void;
}

export type CellBounds=[number,number,number,number];
export interface ChunkIndexEntry {id:string;bounds:CellBounds;featureBounds:CellBounds;cellBounds:CellBounds;featureCount:number;contextCount:number;sizeBytes:number;detailCells?:{id:string;featureBounds:CellBounds;featureCount:number;heightAllowanceM:number;terrainRangeM?:[number,number];buildingCandidates?:{id:string;bounds:CellBounds;heightAllowanceM:number;terrainRangeM?:[number,number]}[]}[]}
export interface ChunkIndex {version:1;manifestVersion:2;chunkSizeM:number;frameId:string;bounds:CellBounds;chunks:ChunkIndexEntry[];lodHierarchy?:{version:1;baseSizeM:500;levels:{sizeM:1000|2000;parents:{id:string;cellBounds:CellBounds;children:string[]}[]}[]}}
export interface StreamStats {idle:number;queued:number;fetching:number;prepared:number;compiling:number;mounting:number;ready:number;failed:number;deferred:number;evictions:number;pendingBytes:number;estimatedCpuBytes:number;estimatedGpuBytes:number;maxCpuBytes:number|null;maxGpuBytes:number|null;overBudget:boolean;prefetchHits:number;prefetchBodyHits:number;backgroundActive:number;peakBackgroundActive:number;peakActive:number;backgroundLimit:number;concurrency:number;preemptions:number;backgroundDesired:number;backgroundReady:number;zoomPrefetchDesired:number;zoomPrefetchReady:number;maxReady:number;maxSelected:number;visibleDeferred:number;desired:number;active:number;settled:boolean;desiredIds:string[];readyIds:string[]}
export class ChunkStreamingController {constructor(options:{index:ChunkIndex;load:(meta:ChunkIndexEntry,options:{signal:AbortSignal;priority:()=>number})=>Promise<WorldChunk>;prepare?:(chunk:WorldChunk,signal:AbortSignal)=>Promise<()=>void>;compile:(chunk:WorldChunk,options:{signal:AbortSignal;priority:()=>number;generation:number;quality:'coarse'|'medium'|'full'})=>Promise<{payload:CompiledChunk;compileMs:number}>;prepareMount:(chunk:WorldChunk,result:{payload:CompiledChunk;compileMs:number},options:{signal:AbortSignal;priority:()=>number;quality:'coarse'|'medium'|'full'})=>Promise<{commit:()=>void;dispose:()=>void}>;mountQueue:{enqueue:(run:()=>void,options:{signal:AbortSignal;priority:()=>number})=>Promise<unknown>};unmount:(id:string)=>void;onChange?:(id:string,state:string)=>void;concurrency?:number;maxReady?:number;maxSelected?:number;deferFullUpgrade?:()=>boolean;allowBackground?:()=>boolean;maxBackgroundActive?:number;maxCpuBytes?:number;maxGpuBytes?:number;maxPendingBytes?:number;cost?:(id:string)=>{cpu:number;gpu:number};sharedCost?:()=>{cpu:number;gpu:number};hysteresisM?:number;hysteresisMs?:number;retryMs?:number;maxRetries?:number});update(visible:CellBounds,focus:XZ,options:{overview?:boolean;forced?:string[];quality?:'coarse'|'medium'|'full';selection:{meta:ChunkIndexEntry;quality:'coarse'|'medium'|'full';visible:boolean;zoomTarget?:boolean}[];maxReady?:number;maxSelected?:number}):void;setParallelism(concurrency:number,maxBackgroundActive:number):void;stats():StreamStats;pause():void;resume():void;drain():Promise<void>;dispose():Promise<void>;}
export class TerrainTilePool {constructor(options:{load:(id:string,signal:AbortSignal)=>Promise<TerrainTile>;mount:(tile:TerrainTile)=>void;unmount:(id:string)=>void;concurrency?:number});acquire(ids:Iterable<string>,signal?:AbortSignal):Promise<()=>void>;drain():Promise<void>;}
export function projectedBounds(corners:{origin:number[];direction:number[]}[],heightRange:[number,number],margin?:number):CellBounds;
