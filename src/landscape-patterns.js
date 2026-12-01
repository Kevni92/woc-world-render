import * as THREE from 'three';
export function fieldTexture(vineyard=false){
 const n=64,data=new Uint8Array(n*n*4);
 for(let z=0;z<n;z++)for(let x=0;x<n;x++){const phase=x/n*4,band=phase-Math.floor(phase),shade=vineyard?(band<.32?.48:.98):(.69+.26*Math.cos(phase*Math.PI*2)),i=(z*n+x)*4;data[i]=data[i+1]=data[i+2]=Math.round(255*shade);data[i+3]=255;}
 const t=new THREE.DataTexture(data,n,n);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}
export function fieldUV(g,id){const p=g.getAttribute('position'),uv=new Float32Array(p.count*2),scale=id==='area.vineyard'?10:20;for(let i=0;i<p.count;i++){uv[i*2]=(p.getX(i)+p.getZ(i)*.35)/scale;uv[i*2+1]=p.getZ(i)/scale;}g.setAttribute('uv',new THREE.BufferAttribute(uv,2));}
