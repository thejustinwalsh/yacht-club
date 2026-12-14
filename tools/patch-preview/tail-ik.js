import { MathUtils, PropertyBinding, Quaternion, Vector3 } from 'three';

// Presentation-only overlay: restore -> mixer -> capture -> solve -> blend.
// Never feed the previous IK result back into the animation's base pose.
export class TailIK {
  constructor(asset) {
    this.asset=asset;
    this.bones=['tail.01','tail.02','tail.03','tail.04','tail.05','tail.tip'].map(name=>asset.getObjectByName(PropertyBinding.sanitizeNodeName(name)));
    if(this.bones.some(b=>!b?.isBone))throw new Error('Patch tail rig is incomplete');
    this.base=this.bones.map(b=>b.quaternion.clone());
    this.limits=[35,65,80,85,90,110].map(MathUtils.degToRad);
    this.target=new Vector3();this.smoothed=new Vector3();this.weight=0;this.enabled=false;this.initialized=false;
    this.tip=this.bones.at(-1);
    asset.updateMatrixWorld(true);
    // Calibrated arrow apex in this candidate's bind pose. The automatic rig's
    // +Y axis does not line up with the modeled arrowhead; keep this asset-specific.
    this.tipOffset=this.tip.worldToLocal(new Vector3(-.435,.555,.373));
    this.aimAxis=this.tipOffset.clone().normalize();
    this.reach=this.bones.slice(1).reduce((sum,b)=>sum+b.position.length(),0);
  }
  restore(){this.bones.forEach((b,i)=>b.quaternion.copy(this.base[i]));}
  capture(){this.bones.forEach((b,i)=>this.base[i].copy(b.quaternion));}
  setTarget(target){this.target.copy(target);this.enabled=true;if(!this.initialized){this.smoothed.copy(target);this.initialized=true;}}
  release(){this.enabled=false;}
  constrain(index){
    const bone=this.bones[index],angle=this.base[index].angleTo(bone.quaternion);
    if(angle>this.limits[index])bone.quaternion.copy(this.base[index].clone().slerp(bone.quaternion,this.limits[index]/angle));
  }
  update(dt,reducedMotion=false){
    const alpha=reducedMotion?1:1-Math.exp(-14*dt);
    this.weight=MathUtils.lerp(this.weight,this.enabled?1:0,alpha);
    if(Math.abs(this.weight-(this.enabled?1:0))<.001)this.weight=this.enabled?1:0;
    this.smoothed.lerp(this.target,alpha);
    if(this.smoothed.distanceToSquared(this.target)<1e-8)this.smoothed.copy(this.target);
    if(this.weight===0)return false;
    this.asset.updateMatrixWorld(true);
    const root=this.bones[0].getWorldPosition(new Vector3());
    const direction=this.smoothed.clone().sub(root);
    // Aim toward distant UI targets without stretching any bone.
    const goal=root.clone().add(direction.clone().clampLength(0,this.reach*.88));
    const pivot=new Vector3(),end=new Vector3(),from=new Vector3(),to=new Vector3();
    const worldQ=new Quaternion(),delta=new Quaternion();
    for(let iteration=0;iteration<10;iteration++){
      for(let i=this.bones.length-2;i>=0;i--){
        const bone=this.bones[i];bone.getWorldPosition(pivot);this.tip.getWorldPosition(end);
        from.copy(end).sub(pivot);to.copy(goal).sub(pivot);
        if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)continue;
        bone.getWorldQuaternion(worldQ).invert();from.applyQuaternion(worldQ).normalize();to.applyQuaternion(worldQ).normalize();
        delta.setFromUnitVectors(from,to);bone.quaternion.multiply(delta);this.constrain(i);
        bone.updateWorldMatrix(false,true);
      }
      if(this.tip.getWorldPosition(end).distanceToSquared(goal)<1e-5)break;
    }
    // Aim the calibrated arrowhead axis independently of the chain's reach.
    this.tip.getWorldPosition(pivot);this.tip.getWorldQuaternion(worldQ).invert();
    to.copy(this.smoothed).sub(pivot).applyQuaternion(worldQ).normalize();
    if(to.lengthSq()>0){delta.setFromUnitVectors(this.aimAxis,to);this.tip.quaternion.multiply(delta);this.constrain(5);}
    this.bones.forEach((b,i)=>b.quaternion.copy(this.base[i].clone().slerp(b.quaternion,this.weight)));
    this.asset.updateMatrixWorld(true);
    return this.weight!==(this.enabled?1:0)||this.smoothed.distanceToSquared(this.target)>1e-8;
  }
  endpoint(){return this.tip.localToWorld(this.tipOffset.clone());}
  inspect(){return {enabled:this.enabled,weight:this.weight,target:this.target.toArray(),tip:this.endpoint().toArray(),angles:this.bones.map((b,i)=>this.base[i].angleTo(b.quaternion)),limits:this.limits,rotations:this.bones.map(b=>b.quaternion.toArray())};}
}
