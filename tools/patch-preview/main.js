import { mountVoiceAudition } from './voice-audition.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { tuneShell, contactShadowTexture } from './materials.js';
import { EyeDisplay } from './eye-display.js';
import { TailIK } from './tail-ik.js';
import patchUrl from '../../assets/patch/runtime/patch.glb?url';

const stage=document.querySelector('#stage');
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.05;
renderer.shadowMap.enabled=false; renderer.shadowMap.type=THREE.PCFShadowMap;
stage.append(renderer.domElement);
const scene=new THREE.Scene();
const pmrem=new THREE.PMREMGenerator(renderer);
scene.environment=pmrem.fromScene(new RoomEnvironment(),.04).texture;
scene.environmentIntensity=.8; pmrem.dispose();
const camera=new THREE.PerspectiveCamera(32,1,.01,100);
const key=new THREE.DirectionalLight(0xffebd9,2.5); key.position.set(2,3,4);key.castShadow=true; key.shadow.mapSize.set(1024,1024); key.shadow.camera.left=-1;key.shadow.camera.right=1; key.shadow.camera.top=1.5;key.shadow.camera.bottom=-1;key.shadow.normalBias=.012;scene.add(key);
const rim=new THREE.DirectionalLight(0xb1a1ff,1.25);rim.position.set(-2,1,-2);scene.add(rim);
const fill=new THREE.DirectionalLight(0xe4ecff,.55);fill.position.set(1,1,-3);scene.add(fill);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(1.35,1),new THREE.MeshBasicMaterial({map:contactShadowTexture(),transparent:true,depthWrite:false}));floor.rotation.x=-Math.PI/2;floor.position.set(.03,-.002,0);scene.add(floor);
let mixer,asset,clips=[],running=false,frame=0,last=0,draws=0,current='rest';
const state=document.querySelector('#state');
const repeat=document.querySelector('#repeat');
const progress=document.querySelector('#progress');
let activeAction,tailIK,eyes,ikMoving=false,eyesMoving=false;
const targetButton=document.querySelector('#tail-target');
const pointerToggle=document.querySelector('#pointing');
const connector=document.querySelector('#tail-connector');
const targetScreen={x:.2,y:.25};
function updateTarget(){
 if(!tailIK||!pointerToggle.checked)return;
 camera.updateMatrixWorld();
 const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(targetScreen.x*2-1,1-targetScreen.y*2),camera);
 const root=tailIK.bones[0].getWorldPosition(new THREE.Vector3());
 const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),root);
 const point=ray.ray.intersectPlane(plane,new THREE.Vector3());if(point)tailIK.setTarget(point);
}
function updateConnector(){
 if(!tailIK||tailIK.weight===0){connector.style.opacity=0;return;}
 const tip=tailIK.endpoint().project(camera);
 const width=stage.clientWidth,height=stage.clientHeight;
 connector.setAttribute('viewBox',`0 0 ${width} ${height}`);
 const line=connector.querySelector('line');line.setAttribute('x1',(tip.x+1)*width/2);line.setAttribute('y1',(1-tip.y)*height/2);line.setAttribute('x2',targetScreen.x*width);line.setAttribute('y2',targetScreen.y*height);
 connector.style.opacity=tailIK.weight;
}
function draw(now){
 frame=0;if(document.hidden)return;
 const dt=Math.max(0,Math.min((now-last)/1000,.05));last=now;
 tailIK?.restore();if(running)mixer.update(dt);tailIK?.capture();
 ikMoving=tailIK?.update(dt,matchMedia('(prefers-reduced-motion: reduce)').matches)??false;
 eyesMoving=eyes?.update(dt,matchMedia('(prefers-reduced-motion: reduce)').matches)??false;
 updateConnector();progress.value=activeAction?.getClip().duration ? activeAction.time/activeAction.getClip().duration : 0;
 renderer.render(scene,camera);draws++;if(running||ikMoving||eyesMoving)frame=requestAnimationFrame(draw);
}
function invalidate(){if(!frame&&!document.hidden){last=performance.now();frame=requestAnimationFrame(draw);}}
function view(){const views={front:[2,1.05,2.3],face:[2.9,.8,0],side:[0,1,2.9],back:[-2.9,1,0]};camera.position.set(...views[document.querySelector('#angle').value]);camera.lookAt(0,.5,0);updateTarget();invalidate();}
function resize(){const {width,height}=stage.getBoundingClientRect();renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();updateTarget();invalidate();}
new ResizeObserver(resize).observe(stage);
function play(name){
 if(!mixer)return;
 tailIK?.restore();mixer.stopAllAction();current=name;
 const clip=clips.find(c=>c.name===name); const action=mixer.clipAction(clip);activeAction=action;action.reset().setLoop(repeat.checked&&name!=='rest'?THREE.LoopRepeat:THREE.LoopOnce,repeat.checked?Infinity:1);action.clampWhenFinished=true;action.setEffectiveTimeScale(.55);action.play();
 running=name!=='rest';
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){mixer.update(clip.duration*.5);running=false;}else mixer.update(0);
 state.textContent=running?`${name.replaceAll('_',' ')} · ${repeat.checked?'repeating':'playing'} at 0.55×`:`${name.replaceAll('_',' ')} · ${name!=='rest'&&matchMedia('(prefers-reduced-motion: reduce)').matches?'static pose · reduced motion':'settled'}`;
 tailIK?.capture();
 for(const b of document.querySelectorAll('#controls button'))b.setAttribute('aria-pressed',String(b.dataset.clip===name));invalidate();
}
try{
const gltf=await new GLTFLoader().loadAsync(patchUrl);
asset=gltf.scene;clips=gltf.animations;
asset.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});scene.add(asset);tuneShell(asset);
try{eyes=await EyeDisplay.create(asset);}catch(error){console.error(error);}
try{tailIK=new TailIK(asset);}catch(error){pointerToggle.disabled=true;document.querySelector('#ik-status').textContent='Tail targeting unavailable; animation preview remains usable.';console.error(error);}
mixer=new THREE.AnimationMixer(asset);mixer.addEventListener('finished',()=>{running=false;state.textContent=`${current.replaceAll('_',' ')} · settled`;});
for(const c of clips){const b=document.createElement('button');b.textContent=c.name.replaceAll('_',' ');b.dataset.clip=c.name;b.onclick=()=>play(c.name);document.querySelector('#controls').append(b);}
view();resize();play('rest');
}catch(error){state.textContent='Asset failed to load. Check the local preview console.';console.error(error);}
document.querySelector('#angle').onchange=view;
document.querySelector('#theme').onclick=()=>{document.body.classList.toggle('light');invalidate();};
document.querySelector('#stop').onclick=()=>{pointerToggle.checked=false;targetButton.hidden=true;tailIK?.release();play('rest');};
repeat.onchange=()=>play(current);
document.querySelector('#expression').onchange=e=>{eyes?.setExpression(e.target.value);invalidate();};
document.querySelector('#blink').onclick=()=>{eyes?.blink();invalidate();};
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;}else invalidate();});
// Read-only inspection surface for browser verification; actions use the UI.
export function inspect(){return {ready:!!asset,clips:clips.map(c=>c.name),running,draws,current,pendingFrame:!!frame,repeat:repeat.checked,tail:tailIK?.inspect(),eyes:eyes?.inspect(),eyesMoving,ikMoving,clipTime:activeAction?.time,render:{...renderer.info.render},head:asset?.getObjectByName('head')?.quaternion.toArray()};}

pointerToggle.onchange=()=>{targetButton.hidden=!pointerToggle.checked;if(pointerToggle.checked)updateTarget();else tailIK?.release();invalidate();};
let dragging=false;
function moveTarget(event){const r=stage.getBoundingClientRect();targetScreen.x=THREE.MathUtils.clamp((event.clientX-r.left)/r.width,.06,.94);targetScreen.y=THREE.MathUtils.clamp((event.clientY-r.top)/r.height,.06,.94);targetButton.style.left=`${targetScreen.x*100}%`;targetButton.style.top=`${targetScreen.y*100}%`;updateTarget();invalidate();}
targetButton.onpointerdown=e=>{dragging=true;targetButton.setPointerCapture(e.pointerId);e.preventDefault();};
targetButton.onpointermove=e=>{if(dragging)moveTarget(e);};
targetButton.onpointerup=targetButton.onpointercancel=()=>{dragging=false;};
targetButton.onkeydown=e=>{const keys={ArrowLeft:[-.04,0],ArrowRight:[.04,0],ArrowUp:[0,-.04],ArrowDown:[0,.04]};if(!keys[e.key])return;e.preventDefault();const r=stage.getBoundingClientRect();moveTarget({clientX:r.left+(targetScreen.x+keys[e.key][0])*r.width,clientY:r.top+(targetScreen.y+keys[e.key][1])*r.height});};

mountVoiceAudition();
