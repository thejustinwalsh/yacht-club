import { TextureLoader, LinearFilter, SRGBColorSpace } from 'three';
import lidsSvg from '../../assets/patch/textures/eyes/oled-emotes.svg?raw';

// Preloaded OLED replacement graphics. Unlit screen pixels suppress the old
// painted pupils and their PBR highlights without modifying the Tripo mesh.
export class EyeDisplay {
 static async create(asset){
  const texture=await new TextureLoader().loadAsync(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(lidsSvg)}`);
  texture.colorSpace=SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=texture.magFilter=LinearFilter;
  return new EyeDisplay(asset,texture);
 }
 constructor(asset,texture){
  const material=asset.getObjectByName('Patch').material;
  this.uniforms={lidAtlas:{value:texture},lidFrame:{value:0}};
  this.expression='calm';this.elapsed=null;this.blinks=0;
  const previous=material.onBeforeCompile;
  material.customProgramCacheKey=()=> 'patch-oled-emotes-v1';
  material.onBeforeCompile=shader=>{
   previous(shader);Object.assign(shader.uniforms,this.uniforms);
   shader.vertexShader='varying vec3 eyeSurfacePosition;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\neyeSurfacePosition=position;');
   shader.fragmentShader=`varying vec3 eyeSurfacePosition;
    uniform sampler2D lidAtlas;
    uniform float lidFrame;
    vec4 eyeLid(vec2 center){
      vec2 uv=(eyeSurfacePosition.zy-center)/vec2(.142,.188)+.5;
      if(eyeSurfacePosition.x<.40||any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(0.);
      return texture2D(lidAtlas,vec2((lidFrame+uv.x)/10.,uv.y));
    }
   `+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
     vec4 eyeTexel=eyeLid(vec2(-.155,.650))+eyeLid(vec2(.128,.639));
     float lidCoverage=eyeTexel.a;
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.009,.012,.018),lidCoverage);
   `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
     totalEmissiveRadiance=totalEmissiveRadiance*(1.-lidCoverage)+eyeTexel.rgb*.95;
   `);
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
     outgoingLight=mix(outgoingLight,vec3(.003,.004,.006)+eyeTexel.rgb*.95,lidCoverage);
     #include <opaque_fragment>
   `);
  };
  material.needsUpdate=true;
 }
 setExpression(name){if(!['calm','happy','focused','sleepy','surprised','sparkle','love'].includes(name))return;this.expression=name;}
 blink(){this.elapsed=0;this.blinks++;}
 update(dt,reduced=false){
  let frame={calm:0,happy:4,focused:5,sleepy:6,surprised:7,sparkle:8,love:9}[this.expression];
  if(this.elapsed!==null){
   this.elapsed+=dt;
   const sequence=[0,1,2,3,3,2,1,0];
   if(reduced||this.elapsed>=.32)this.elapsed=null;
   else frame=sequence[Math.min(7,Math.floor(this.elapsed/.04))];
  }
  this.uniforms.lidFrame.value=frame;
  return this.elapsed!==null;
 }
 inspect(){return {expression:this.expression,frame:this.uniforms.lidFrame.value,blinking:this.elapsed!==null,blinks:this.blinks,mode:'oled-texture-flipbook'};}
}
