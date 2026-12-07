// Direction-based retargeting of BVH motion capture (e.g. the CMU database)
// onto a skinned character. Rest poses differ between rigs, so copying local
// rotations twists limbs. Instead every character segment is pointed along the
// matching source segment's world direction, and the pelvis and chest are
// aligned by an up/right basis. The character keeps its own proportions; bone
// twist around the segment axis is not transferred.
import * as THREE from "three";
import type { BVH } from "three/addons/loaders/BVHLoader.js";
import type { Character } from "../characters/skinned";
import type { Joint } from "../characters/boneMap";

const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** Source joint names in the CMU BVH conversion (Bruce Hahne / cgspeed). */
export const cmuJoints = {
  hips: "Hips",
  spine: "Spine",
  chest: "Spine1",
  neck: "Neck1",
  head: "Head",
  leftClavicle: "LeftShoulder",
  leftShoulder: "LeftArm",
  leftElbow: "LeftForeArm",
  leftWrist: "LeftHand",
  rightClavicle: "RightShoulder",
  rightShoulder: "RightArm",
  rightElbow: "RightForeArm",
  rightWrist: "RightHand",
  leftHip: "LeftUpLeg",
  leftKnee: "LeftLeg",
  leftAnkle: "LeftFoot",
  leftToe: "LeftToeBase",
  rightHip: "RightUpLeg",
  rightKnee: "RightLeg",
  rightAnkle: "RightFoot",
  rightToe: "RightToeBase",
} as const satisfies Partial<Record<Joint, string>>;
type SourceJoint = keyof typeof cmuJoints;

/** Rotation whose basis maps x→right, y→up (orthonormalised, up kept exact). */
export function basis(up: THREE.Vector3, right: THREE.Vector3) {
  const y = up.clone().normalize();
  const z = new THREE.Vector3().crossVectors(right, y).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, z),
  );
}

/** Rotate `bone` in world space so (curUp, curRight) becomes (up, right). */
function alignBasis(
  bone: THREE.Bone,
  curUp: THREE.Vector3,
  curRight: THREE.Vector3,
  up: THREE.Vector3,
  right: THREE.Vector3,
) {
  const delta = basis(up, right).multiply(basis(curUp, curRight).invert());
  const desired = delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  bone.quaternion.copy(
    bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(desired),
  );
  bone.updateWorldMatrix(false, true);
}

/** Rotate `bone` so the vector bone→end points along `direction` (world). */
function aim(bone: THREE.Bone, end: THREE.Object3D, direction: THREE.Vector3) {
  const from = world(end).sub(world(bone));
  if (from.lengthSq() < 1e-12 || direction.lengthSq() < 1e-12) return;
  const delta = new THREE.Quaternion().setFromUnitVectors(
    from.normalize(),
    direction.clone().normalize(),
  );
  const desired = delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  bone.quaternion.copy(
    bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(desired),
  );
  bone.updateWorldMatrix(false, true);
}

export interface BvhOptions {
  /** Seconds into the source clip where the motion starts. */
  start?: number;
  /** Length used for grounding and centring (seconds). */
  window?: number;
  /** Remove horizontal root travel so the performer dances in place. */
  inPlace?: boolean;
  /** Playback rate: output time t samples the clip at start + t * speed. */
  speed?: number;
}

export function bvhMotion(
  character: Character,
  bvh: BVH,
  options: BvhOptions = {},
) {
  const start = options.start ?? 0,
    window = options.window ?? 10,
    speed = options.speed ?? 1;
  const root = new THREE.Group();
  root.add(bvh.skeleton.bones[0]!);
  const byName = new Map(bvh.skeleton.bones.map((b) => [b.name, b]));
  const source = {} as Record<SourceJoint, THREE.Bone>;
  for (const [joint, name] of Object.entries(cmuJoints)) {
    const bone = byName.get(name);
    if (!bone) throw new Error(`BVH is missing joint ${name}`);
    source[joint as SourceJoint] = bone;
  }
  const tracks = bvh.clip.tracks.map((track) => {
    const split = track.name.lastIndexOf(".");
    const bone = byName.get(track.name.slice(0, split));
    if (!bone) throw new Error(`Missing BVH bone for ${track.name}`);
    return {
      bone,
      property: track.name.slice(split + 1),
      interpolant: (
        track as THREE.KeyframeTrack & { createInterpolant(): THREE.Interpolant }
      ).createInterpolant(),
    };
  });
  const duration = bvh.clip.duration;
  if (start >= duration) throw new Error(`BVH start ${start}s beyond clip ${duration}s`);
  function pose(time: number) {
    const t = Math.min(duration, start + Math.max(0, time) * speed);
    for (const { bone, property, interpolant } of tracks) {
      const value = interpolant.evaluate(t);
      if (property === "quaternion") bone.quaternion.fromArray(value).normalize();
      else if (property === "position") bone.position.fromArray(value);
    }
    root.updateMatrixWorld(true);
  }
  const p = (j: SourceJoint) => world(source[j]);

  // Fixed source→character transform for the whole shot: uniform scale from
  // leg length, a yaw that turns the performer toward +z (the camera), and an
  // offset that centres the window and puts the lowest foot on the floor.
  const b = character.bones;
  character.reset();
  const charLeg =
    world(b.leftHip!).distanceTo(world(b.leftKnee!)) +
    world(b.leftKnee!).distanceTo(world(b.leftAnkle!));
  pose(0);
  const srcLeg =
    p("leftHip").distanceTo(p("leftKnee")) + p("leftKnee").distanceTo(p("leftAnkle"));
  const scale = charLeg / srcLeg;
  // Facing: the torso normal, if it is mostly horizontal (standing, kneeling,
  // lying on the side). Lying on the back or front it points at the ceiling or
  // floor, so turn the hip axis toward the camera instead: a side view, the
  // readable angle for bridges, crunches and push-ups.
  const hipAxis = p("rightHip").sub(p("leftHip"));
  const torsoNormal = new THREE.Vector3().crossVectors(p("chest").sub(p("hips")), hipAxis);
  const flat = Math.hypot(torsoNormal.x, torsoNormal.z) < 0.5 * torsoNormal.length();
  const forward0 = flat ? hipAxis : torsoNormal;
  const yaw = Math.atan2(forward0.x, forward0.z);
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  character.reset();
  const charLowest = Math.min(
    ...(["leftAnkle", "rightAnkle", "leftToe", "rightToe"] as const)
      .filter((j) => b[j])
      .map((j) => world(b[j]!).y),
  );
  // Grounding: the lowest point of the body over the window touches the
  // floor. Feet rest at the character's own ankle/toe height; other joints are
  // centres inside the body, so they keep roughly their flesh radius (m) above
  // it. Standing moves are grounded by the feet as before; floor moves by the
  // back, hips or shoulders.
  const radius: Partial<Record<SourceJoint, number>> = {
    hips: 0.1, spine: 0.1, chest: 0.1, neck: 0.06, head: 0.1,
    leftShoulder: 0.06, rightShoulder: 0.06, leftElbow: 0.04, rightElbow: 0.04,
    leftWrist: 0.03, rightWrist: 0.03, leftHip: 0.08, rightHip: 0.08,
    leftKnee: 0.06, rightKnee: 0.06,
  };
  const feet = ["leftAnkle", "rightAnkle", "leftToe", "rightToe"] as const;
  const samples: THREE.Vector3[] = [];
  let floor = Infinity; // in scaled source units: y * scale - clearance
  for (let s = 0; s <= window; s += 1 / 30) {
    pose(s);
    samples.push(p("hips"));
    for (const j of feet) floor = Math.min(floor, p(j).y * scale - charLowest);
    for (const [j, r] of Object.entries(radius) as Array<[SourceJoint, number]>)
      floor = Math.min(floor, p(j).y * scale - r);
  }
  const lowest = floor / scale;
  const centre = samples
    .reduce((a, v) => a.add(v), new THREE.Vector3())
    .divideScalar(samples.length);
  character.reset();
  const pelvisZ = world(b.hips!).z;
  const toCharacter = (v: THREE.Vector3) =>
    v
      .clone()
      .sub(new THREE.Vector3(centre.x, lowest, centre.z))
      .applyQuaternion(turn)
      .multiplyScalar(scale)
      .add(new THREE.Vector3(0, 0, pelvisZ));
  const dir = (from: SourceJoint, to: SourceJoint) =>
    p(to).sub(p(from)).applyQuaternion(turn);

  return (time: number) => {
    character.reset();
    pose(time);
    const hips = p("hips");
    if (options.inPlace) {
      hips.x = centre.x;
      hips.z = centre.z;
    }
    b.hips!.position.copy(b.hips!.parent!.worldToLocal(toCharacter(hips)));
    character.group.updateMatrixWorld(true);
    const right = (l: THREE.Bone, r: THREE.Bone) => world(r).sub(world(l));
    alignBasis(
      b.hips!,
      world(b.spine ?? b.chest!).sub(world(b.hips!)),
      right(b.leftHip!, b.rightHip!),
      dir("hips", "chest"),
      dir("leftHip", "rightHip"),
    );
    if (b.spine && b.neck)
      alignBasis(
        b.spine,
        world(b.neck).sub(world(b.spine)),
        right(b.leftShoulder!, b.rightShoulder!),
        dir("spine", "neck"),
        dir("leftShoulder", "rightShoulder"),
      );
    if (b.chest && b.neck)
      alignBasis(
        b.chest,
        world(b.neck).sub(world(b.chest)),
        right(b.leftShoulder!, b.rightShoulder!),
        dir("chest", "neck"),
        dir("leftShoulder", "rightShoulder"),
      );
    if (b.neck) aim(b.neck, b.head!, dir("neck", "head"));
    const chain: Array<[Joint, Joint, SourceJoint, SourceJoint]> = [];
    for (const s of ["left", "right"] as const)
      chain.push(
        [`${s}Shoulder`, `${s}Elbow`, `${s}Shoulder`, `${s}Elbow`],
        [`${s}Elbow`, `${s}Wrist`, `${s}Elbow`, `${s}Wrist`],
        [`${s}Hip`, `${s}Knee`, `${s}Hip`, `${s}Knee`],
        [`${s}Knee`, `${s}Ankle`, `${s}Knee`, `${s}Ankle`],
        [`${s}Ankle`, `${s}Toe`, `${s}Ankle`, `${s}Toe`],
      );
    for (const [bone, end, from, to] of chain)
      if (b[bone] && b[end]) aim(b[bone]!, b[end]!, dir(from, to));
    character.group.updateMatrixWorld(true);
  };
}
