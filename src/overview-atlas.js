// A single terrain raster is redrawn from the original overview paths in a
// padded camera-local window, never enlarged from the minimap bitmap.
export const OVERVIEW_TEXTURE_SIZE=2048;
export function boundsOverlap(a,b){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];}
export function geometryBounds(g){const b=[Infinity,Infinity,-Infinity,-Infinity];function walk(q){if(typeof q[0]==='number'){b[0]=Math.min(b[0],q[0]);b[1]=Math.min(b[1],q[1]);b[2]=Math.max(b[2],q[0]);b[3]=Math.max(b[3],q[1]);}else for(const p of q)walk(p);}walk(g.coordinates);return b;}
export function atlasWindow(world,view,previous=null){const v=[Math.max(world[0],view[0]),Math.max(world[1],view[1]),Math.min(world[2],view[2]),Math.min(world[3],view[3])];if(v[2]<=v[0]||v[3]<=v[1])return [...world];const w=v[2]-v[0],h=v[3]-v[1],contains=previous&&v[0]>=previous[0]&&v[1]>=previous[1]&&v[2]<=previous[2]&&v[3]<=previous[3];if(contains&&Math.max(w,h)>=Math.max(previous[2]-previous[0],previous[3]-previous[1])*.45)return previous;const px=Math.max(125,w*.22),pz=Math.max(125,h*.22),step=125;return [Math.max(world[0],Math.floor((v[0]-px)/step)*step),Math.max(world[1],Math.floor((v[1]-pz)/step)*step),Math.min(world[2],Math.ceil((v[2]+px)/step)*step),Math.min(world[3],Math.ceil((v[3]+pz)/step)*step)];}
// Convert world-normalised UV (v points north) into the local atlas rectangle.
// Shared by coarse and detailed terrain through one CanvasTexture transform.
export function atlasUv(world,local,fit,width,height){return {repeat:[(world[2]-world[0])*fit.scale/width,(world[3]-world[1])*fit.scale/height],offset:[(fit.left+(world[0]-local[0])*fit.scale)/width,(height-fit.top-fit.height+(local[3]-world[3])*fit.scale)/height]};}
