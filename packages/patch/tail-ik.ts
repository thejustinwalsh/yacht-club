import {
  MathUtils,
  Object3D,
  PropertyBinding,
  Quaternion,
  Vector3,
  type Bone,
} from "three";

/**
 * Post-animation tail overlay. It restores the mixer pose on every update so
 * pointing never feeds an IK result back into the rig animation.
 */
export class TailIK {
  private readonly bones: Bone[];
  private readonly base: Quaternion[];
  private readonly limits: number[];
  private readonly tip: Bone;
  private readonly tipOffset: Vector3;
  private readonly aimAxis: Vector3;
  private readonly reach: number;
  private readonly target = new Vector3();
  private readonly smoothed = new Vector3();
  private enabled = false;
  private initialized = false;
  private weight = 0;

  constructor(private readonly asset: Object3D) {
    this.bones = ["tail.01", "tail.02", "tail.03", "tail.04", "tail.05", "tail.tip"]
      .map((name) => asset.getObjectByName(PropertyBinding.sanitizeNodeName(name)))
      .map((bone) => {
        if (!(bone && "isBone" in bone && bone.isBone)) {
          throw new Error("Patch tail rig is incomplete.");
        }
        return bone as Bone;
      });
    this.base = this.bones.map((bone) => bone.quaternion.clone());
    this.limits = [35, 65, 80, 85, 90, 110].map(MathUtils.degToRad);
    this.tip = this.bones.at(-1)!;
    asset.updateMatrixWorld(true);
    this.tipOffset = this.tip.worldToLocal(new Vector3(-0.435, 0.555, 0.373));
    this.aimAxis = this.tipOffset.clone().normalize();
    this.reach = this.bones.slice(1).reduce((sum, bone) => sum + bone.position.length(), 0);
  }

  restore() {
    this.bones.forEach((bone, index) => bone.quaternion.copy(this.base[index]!));
  }

  capture() {
    this.bones.forEach((bone, index) => this.base[index]!.copy(bone.quaternion));
  }

  setTarget(target: Vector3) {
    this.target.copy(target);
    this.enabled = true;
    if (!this.initialized) {
      this.smoothed.copy(target);
      this.initialized = true;
    }
  }

  release() {
    this.enabled = false;
  }

  getRootPosition() {
    return this.bones[0]!.getWorldPosition(new Vector3());
  }

  get isActive() {
    return this.enabled || this.weight > 0;
  }

  private constrain(index: number) {
    const bone = this.bones[index]!;
    const angle = this.base[index]!.angleTo(bone.quaternion);
    const limit = this.limits[index]!;
    if (angle > limit) {
      bone.quaternion.copy(this.base[index]!.clone().slerp(bone.quaternion, limit / angle));
    }
  }

  update(delta: number, reducedMotion: boolean) {
    const alpha = reducedMotion ? 1 : 1 - Math.exp(-14 * delta);
    this.weight = MathUtils.lerp(this.weight, this.enabled ? 1 : 0, alpha);
    if (Math.abs(this.weight - (this.enabled ? 1 : 0)) < 0.001) {
      this.weight = this.enabled ? 1 : 0;
    }
    this.smoothed.lerp(this.target, alpha);
    if (this.smoothed.distanceToSquared(this.target) < 1e-8) this.smoothed.copy(this.target);
    if (this.weight === 0) return false;

    this.asset.updateMatrixWorld(true);
    const root = this.bones[0]!.getWorldPosition(new Vector3());
    const direction = this.smoothed.clone().sub(root);
    const goal = root.clone().add(direction.clone().clampLength(0, this.reach * 0.88));
    const pivot = new Vector3();
    const end = new Vector3();
    const from = new Vector3();
    const to = new Vector3();
    const worldQuaternion = new Quaternion();
    const deltaQuaternion = new Quaternion();

    for (let iteration = 0; iteration < 10; iteration += 1) {
      for (let index = this.bones.length - 2; index >= 0; index -= 1) {
        const bone = this.bones[index]!;
        bone.getWorldPosition(pivot);
        this.tip.getWorldPosition(end);
        from.copy(end).sub(pivot);
        to.copy(goal).sub(pivot);
        if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) continue;
        bone.getWorldQuaternion(worldQuaternion).invert();
        from.applyQuaternion(worldQuaternion).normalize();
        to.applyQuaternion(worldQuaternion).normalize();
        deltaQuaternion.setFromUnitVectors(from, to);
        bone.quaternion.multiply(deltaQuaternion);
        this.constrain(index);
        bone.updateWorldMatrix(false, true);
      }
      if (this.tip.getWorldPosition(end).distanceToSquared(goal) < 1e-5) break;
    }

    this.tip.getWorldPosition(pivot);
    this.tip.getWorldQuaternion(worldQuaternion).invert();
    to.copy(this.smoothed).sub(pivot).applyQuaternion(worldQuaternion).normalize();
    if (to.lengthSq() > 0) {
      deltaQuaternion.setFromUnitVectors(this.aimAxis, to);
      this.tip.quaternion.multiply(deltaQuaternion);
      this.constrain(5);
    }
    this.bones.forEach((bone, index) =>
      bone.quaternion.copy(this.base[index]!.clone().slerp(bone.quaternion, this.weight)),
    );
    this.asset.updateMatrixWorld(true);
    return this.weight !== (this.enabled ? 1 : 0) || this.smoothed.distanceToSquared(this.target) > 1e-8;
  }
}
