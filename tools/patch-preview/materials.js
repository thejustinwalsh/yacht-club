import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';

export function tuneShell(asset){
  const body=asset.getObjectByName('Patch');
  if(!body?.isMesh)return;
  const old=body.material;
  // Use ordinary PBR, keeping the atlas' wear and normal detail. No clearcoat
  // lobe or runtime noise textures on the phone path.
  const m=new MeshStandardMaterial({map:old.map,normalMap:old.normalMap,normalScale:old.normalScale,
    roughnessMap:old.roughnessMap,metalnessMap:old.metalnessMap,
    emissiveMap:old.emissiveMap,emissive:old.emissive,emissiveIntensity:.7,
    metalness:.75,roughness:1});
  m.name='PatchCoatedMetal';m.normalScale.set(.26,.26);
  m.customProgramCacheKey=()=> 'patch-shell-v2';
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor*.68+.16,.32,.82);
    `).replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
      // Keep cream ceramic/repair tape dielectric, graphite shell satin metal.
      float darkShell=1.-smoothstep(.08,.22,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b)));
      metalnessFactor=mix(min(metalnessFactor,.12),.64,darkShell);
      diffuseColor.rgb*=mix(1.,.68,darkShell);
    `);
  };
  body.material=m;
}

// One static, low-resolution contact-shadow texture replaces dynamic shadow maps.
export function contactShadowTexture(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(32,32,3,32,32,31);
  g.addColorStop(0,'rgba(0,0,0,.3)');g.addColorStop(.55,'rgba(0,0,0,.15)');g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);const texture=new CanvasTexture(c);texture.colorSpace=SRGBColorSpace;return texture;
}
