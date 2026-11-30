import * as THREE from 'three';

// A single shared, tileable canopy map for every OSM forest surface.
export function canopyTexture(){
 const n=128,period=12,data=new Uint8Array(n*n*4),rnd=(x,z,k)=>{let h=Math.imul(x+period*(z+1)+k*151,0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
 const mod=v=>(v%period+period)%period;
 for(let z=0;z<n;z++)for(let x=0;x<n;x++){
  const u=x/n*period,v=z/n*period,ix=Math.floor(u),iz=Math.floor(v);let best=9,tint=0;
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   const a=ix+dx,b=iz+dz,wx=mod(a),wz=mod(b),d=(a+rnd(wx,wz,1)-u)**2+(b+rnd(wx,wz,2)-v)**2;
   if(d<best){best=d;tint=rnd(wx,wz,3);}
  }
  const shade=.68+.24*Math.max(0,1-Math.sqrt(best))+.08*tint,k=(z*n+x)*4;
  data[k]=data[k+1]=data[k+2]=Math.round(shade*255);data[k+3]=255;
 }
 const t=new THREE.DataTexture(data,n,n);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}

// Planar world-space coordinates retain the exact OSM polygon and its holes,
// and remain unchanged when the terrain relief is rescaled.
export function forestSurfaceUV(geometry){
 const p=geometry.getAttribute('position'),uv=new Float32Array(p.count*2);
 for(let i=0;i<p.count;i++){uv[i*2]=p.getX(i)/156;uv[i*2+1]=p.getZ(i)/156;}
 geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
}
