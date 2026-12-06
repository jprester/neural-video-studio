import * as THREE from "three";
import { evaluateDance } from "./stepTouch";
import type { Character } from "../characters/skinned";
const v = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
function orient(bone: THREE.Bone, end: THREE.Bone, direction: THREE.Vector3) {
  const before = bone.getWorldQuaternion(new THREE.Quaternion());
  const delta = new THREE.Quaternion().setFromUnitVectors(
    v(end).sub(v(bone)).normalize(),
    direction.normalize(),
  );
  const desired = delta.multiply(before);
  bone.quaternion.copy(
    bone
      .parent!.getWorldQuaternion(new THREE.Quaternion())
      .invert()
      .multiply(desired),
  );
  bone.updateWorldMatrix(false, true);
}
export function solveLimb(
  upper: THREE.Bone,
  lower: THREE.Bone,
  end: THREE.Bone,
  target: THREE.Vector3,
  pole: THREE.Vector3,
) {
  const a = v(upper),
    l1 = a.distanceTo(v(lower)),
    l2 = v(lower).distanceTo(v(end));
  const distance = a.distanceTo(target);
  if (distance > l1 + l2 + 0.0001 || distance < Math.abs(l1 - l2) + 0.0001)
    throw new Error("Unreachable skeletal IK target");
  const direction = target.clone().sub(a).normalize();
  const bend = pole
    .clone()
    .sub(direction.clone().multiplyScalar(pole.dot(direction)))
    .normalize();
  const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance);
  const middle = a
    .clone()
    .addScaledVector(direction, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
  orient(upper, lower, middle.sub(a));
  orient(lower, end, target.clone().sub(v(lower)));
}
export function proceduralMotion(character: Character) {
  const b = character.bones;
  const footQ = {
    left: b.leftAnkle!.getWorldQuaternion(new THREE.Quaternion()),
    right: b.rightAnkle!.getWorldQuaternion(new THREE.Quaternion()),
  };
  const ankleY = (v(b.leftAnkle!).y + v(b.rightAnkle!).y) / 2;
  const leg =
    v(b.leftHip!).distanceTo(v(b.leftKnee!)) +
    v(b.leftKnee!).distanceTo(v(b.leftAnkle!));
  const pelvis0 = v(b.hips!);
  return (time: number, bpm: number) => {
    character.reset();
    const pose = evaluateDance(time, bpm);
    const targetPelvis = new THREE.Vector3(
      -pose.pelvis[0],
      ankleY + leg * 0.91 - (0.94 - pose.pelvis[1]),
      pelvis0.z,
    );
    b.hips!.position.copy(b.hips!.parent!.worldToLocal(targetPelvis));
    character.group.updateMatrixWorld(true);
    for (const side of ["left", "right"] as const) {
      const point = side === "left" ? pose.left : pose.right;
      const ankle = b[`${side}Ankle`]!;
      solveLimb(
        b[`${side}Hip`]!,
        b[`${side}Knee`]!,
        ankle,
        new THREE.Vector3(-point[0], ankleY + point[1], pelvis0.z),
        new THREE.Vector3(0, 0, 1),
      );
      ankle.quaternion.copy(
        ankle
          .parent!.getWorldQuaternion(new THREE.Quaternion())
          .invert()
          .multiply(footQ[side]),
      );
      character.group.updateMatrixWorld(true);
      const shoulder = b[`${side}Shoulder`]!,
        elbow = b[`${side}Elbow`]!,
        wrist = b[`${side}Wrist`]!;
      const length =
        v(shoulder).distanceTo(v(elbow)) + v(elbow).distanceTo(v(wrist));
      const sign = side === "left" ? 1 : -1;
      // Relaxed arms: hands hang close to the thighs with a slight natural
      // bend, and elbows point backward (the character faces +z). A forward
      // pole and a short reach read as flexed, flared arms in neural renders.
      const hand = v(shoulder).add(
        new THREE.Vector3(
          sign * length * 0.1,
          -length * 0.94,
          length * (0.08 + sign * pose.armSwing * 0.18),
        ),
      );
      solveLimb(
        shoulder,
        elbow,
        wrist,
        hand,
        new THREE.Vector3(sign * 0.25, 0, -1),
      );
    }
    character.group.updateMatrixWorld(true);
  };
}
export function nativeMotion(character: Character, clip: THREE.AnimationClip) {
  // Evaluate Three's native track interpolants directly. AnimationMixer's
  // property cache can skip writes after an external bind-pose reset, making
  // repeated seeks depend on the previously evaluated frame.
  const tracks = clip.tracks.map((track) => {
    const split = track.name.lastIndexOf(".");
    const bone = character.root.getObjectByName(track.name.slice(0, split));
    if (!bone) throw new Error(`Missing animation target ${track.name}`);
    return {
      bone,
      property: track.name.slice(split + 1),
      interpolant: (
        track as THREE.KeyframeTrack & {
          createInterpolant(): THREE.Interpolant;
        }
      ).createInterpolant(),
    };
  });
  return (time: number) => {
    character.reset();
    const local = ((time % clip.duration) + clip.duration) % clip.duration;
    for (const { bone, property, interpolant } of tracks) {
      const value = interpolant.evaluate(local);
      if (property === "quaternion")
        bone.quaternion.fromArray(value).normalize();
      else if (property === "position") bone.position.fromArray(value);
      else if (property === "scale") bone.scale.fromArray(value);
    }
    character.group.updateMatrixWorld(true);
  };
}
