export const QUALITY_KEY='woc-world-render.quality.v1';
export const PROFILE_NAMES=Object.freeze(['auto','mobile','balanced','high']);
const profiles=Object.freeze({
 mobile:{dpr:1,minDpr:.8,shadowSize:0,bloom:false,fps:30,antialias:false},
 balanced:{dpr:1.25,minDpr:.9,shadowSize:1024,bloom:true,fps:60,antialias:true},
 high:{dpr:1.5,minDpr:1,shadowSize:2048,bloom:true,fps:60,antialias:true}
});
export function normalizeQuality(value){return PROFILE_NAMES.includes(value)?value:'auto';}
export function initialProfile({mobile=false,hardwareConcurrency=4,deviceMemory=4}={}){
 return mobile||hardwareConcurrency<=4||deviceMemory<=4?'mobile':hardwareConcurrency>=8&&deviceMemory>=8?'high':'balanced';
}
export class RenderQuality{
 constructor({mode='auto',hardware={},clock=()=>performance.now()}={}){this.clock=clock;this.hardware=hardware;this.mode=normalizeQuality(mode);this.reset();}
 reset(){this.base=this.mode==='auto'?initialProfile(this.hardware):this.mode;this.level=0;this.samples=[];this.slow=0;this.fast=0;this.changedAt=this.clock();this.lastP95=null;}
 setMode(mode){mode=normalizeQuality(mode);if(mode===this.mode)return false;this.mode=mode;this.reset();return true;}
 get settings(){const p=profiles[this.base],steps=Math.round((p.dpr-p.minDpr)*10),dpr=Math.max(p.minDpr,Math.round((p.dpr-Math.min(this.level,steps)*.1)*100)/100);return {...p,dpr,bloom:p.bloom&&this.level<=steps,shadowSize:this.level>steps+1?0:p.shadowSize,base:this.base,mode:this.mode,level:this.level};}
 sample(ms,{active=false,cpuBusy=false,submitMs=ms}={}){
  if(this.mode!=='auto'||!active||cpuBusy||!Number.isFinite(ms)||ms<=0||ms>250){this.samples=[];this.slow=0;this.fast=0;return false;}
  this.samples.push({ms,submitMs});if(this.samples.length<20)return false;
  const percentile=values=>values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1],p95=percentile(this.samples.map(s=>s.ms)),submitP95=percentile(this.samples.map(s=>s.submitMs));this.samples=[];this.lastP95=p95;
  const p=profiles[this.base],target=1000/p.fps,elapsed=this.clock()-this.changedAt,max=Math.round((p.dpr-p.minDpr)*10)+(p.shadowSize?2:0);
  this.slow=p95>target*1.25?this.slow+1:0;this.fast=p95<=target*1.1&&submitP95<target*.65?this.fast+1:0;
  if(this.slow>=2&&elapsed>=2000&&this.level<max){this.level++;this.changedAt=this.clock();this.slow=this.fast=0;return true;}
  if(this.fast>=6&&elapsed>=10000&&this.level>0){this.level--;this.changedAt=this.clock();this.slow=this.fast=0;return true;}
  return false;
 }
}
export function frameDemand({hidden=false,dirty=false,moving=false,working=false,animated=false}={}){return !hidden&&(dirty||moving||working||animated);}
