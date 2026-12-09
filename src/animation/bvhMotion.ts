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
  /** Temporal smoothing window in output seconds (0 = off). Joint positions
   * are averaged over the window, which hides extraction jitter that shows in
   * close-ups. */
  smooth?: number;
  /** Floor moves: keep the lowest body point (knee, hand, back) on the floor
   * in every frame, not only over the whole window. Extraction lets the body
   * bob, so kneeling and lying performers hovered between contacts. */
  plant?: boolean;
  /** Scale each joint's motion about its mean position over the window
   * (1 = as extracted). Small extracted moves, like a bridge's hip lift,
   * read as barely moving after neural rendering. */
  amplitude?: number;
  /** Hands near the body in the source (on the hips, on the thighs) are
   * placed at the same spot relative to the rig's own pelvis and thighs, by
   * two-bone IK on the arm. Direction retargeting keeps the source's arm
   * angles, so on a rig with other proportions the hands float off. */
  handContact?: boolean;
}

/** Hand-to-body distance, in hip widths, below which a hand is treated as
 * touching the body (hands on hips or thighs measure ~1.8-2.3 in GVHMR
 * output; free arm moves 3-6), and where the correction has faded out. */
const CONTACT_NEAR = 2.5,
  CONTACT_FAR = 3.2;

/** Distance from p to the segment a-b. */
function segmentDistance(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

/** Pelvis frame: origin between the hip joints, x along the hip axis, y up the
 * torso, z forward. Returns the frame and the scales used to map points. */
function pelvisFrame(
  leftHip: THREE.Vector3,
  rightHip: THREE.Vector3,
  chest: THREE.Vector3,
  knee: THREE.Vector3,
) {
  const origin = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  const x = rightHip.clone().sub(leftHip);
  const width = x.length();
  x.normalize();
  const up = chest.clone().sub(origin);
  const torso = up.length();
  const y = up.addScaledVector(x, -up.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const thigh = knee.distanceTo(leftHip);
  return { origin, x, y, z, width, torso, thigh };
}
type Frame = ReturnType<typeof pelvisFrame>;
/** Point in frame `from` -> the matching point in frame `to`. One scale for
 * all axes: above the pelvis the torso ratio, below it the thigh ratio. Hip
 * joint spacing is no guide to body width (X-Bot's hip joints sit much wider
 * apart than SMPL's for a similar pelvis), so it is not used. */
function mapPoint(p: THREE.Vector3, from: Frame, to: Frame) {
  const d = p.clone().sub(from.origin);
  const lx = d.dot(from.x), ly = d.dot(from.y), lz = d.dot(from.z);
  const k = ly >= 0 ? to.torso / from.torso : to.thigh / from.thigh;
  return to.origin
    .clone()
    .addScaledVector(to.x, lx * k)
    .addScaledVector(to.y, ly * k)
    .addScaledVector(to.z, lz * k);
}

/** Two-bone IK: bend shoulder->elbow->wrist so the wrist reaches `target`,
 * keeping the elbow on the side it already points to. */
function reach(shoulder: THREE.Bone, elbow: THREE.Bone, wrist: THREE.Bone, target: THREE.Vector3) {
  const s = world(shoulder), e = world(elbow), w = world(wrist);
  const a = s.distanceTo(e), b = e.distanceTo(w);
  const toTarget = target.clone().sub(s);
  const c = THREE.MathUtils.clamp(toTarget.length(), Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const axis = toTarget.normalize();
  const pole = e.clone().sub(s);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-10) return;
  pole.normalize();
  const along = (a * a - b * b + c * c) / (2 * c);
  const elbowAt = s.clone().addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
  aim(shoulder, elbow, elbowAt.clone().sub(s));
  aim(elbow, wrist, s.clone().addScaledVector(axis, c).sub(world(elbow)));
}

/** Relaxed finger curl (radians) per knuckle; extracted motion has no hands,
 * and straight rest-pose fingers read as a stiff paddle. */
const CURL = [0.2, 0.3, 0.2];
const THUMB_CURL = [0.05, 0.15, 0.15];
/** Share of the rest-pose thumb-to-finger angle the thumb swings in by. */
const THUMB_TUCK = 0.7;

/** For every finger bone, the local axis that curls it toward the palm. Rigs
 * rest in a T-pose with palms down, so the palm faces world -y at rest. */
function fingerCurls(group: THREE.Object3D) {
  // Mixamo FBX rigs carry a zero-length duplicate of each finger joint as its
  // first child; the next joint is the child bone with another name.
  const next = (o: THREE.Object3D) => o.children.find((c) => c instanceof THREE.Bone && c.name !== o.name);
  const curls: Array<{ bone: THREE.Bone; rotation: THREE.Quaternion }> = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o instanceof THREE.Bone && /Hand(Thumb|Index|Middle|Ring|Pinky)([1-3])$/.exec(o.name);
    if (!m) return;
    const child = next(o);
    if (!child) return;
    const dir = world(child).sub(world(o)).normalize();
    const axis = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, -1, 0));
    if (axis.lengthSq() < 1e-6) return;
    axis.normalize().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert());
    const angle = (m[1] === "Thumb" ? THUMB_CURL : CURL)[Number(m[2]) - 1]!;
    const rotation = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    if (m[1] === "Thumb" && m[2] === "1") {
      // Rest-pose thumbs splay ~45 degrees from the palm; the neural render
      // copies that as a thumb sticking out. Swing it toward the middle
      // finger so the hand reads as a relaxed, closed palm.
      const middle = o.parent?.children.find((c) => c instanceof THREE.Bone && /HandMiddle1$/.test(c.name));
      const tip = middle && next(middle);
      if (middle && tip) {
        const toward = world(tip).sub(world(middle)).normalize();
        const swing = new THREE.Vector3().crossVectors(dir, toward);
        const between = dir.angleTo(toward);
        if (swing.lengthSq() > 1e-6) {
          swing.normalize().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert());
          rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(swing, between * THUMB_TUCK));
        }
      }
    }
    curls.push({ bone: o, rotation });
  });
  return curls;
}

export function bvhMotion(
  character: Character,
  bvh: BVH,
  options: BvhOptions = {},
) {
  const start = options.start ?? 0,
    window = options.window ?? 10,
    speed = options.speed ?? 1,
    smooth = options.smooth ?? 0,
    amplitude = options.amplitude ?? 1;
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
  const joints = Object.keys(cmuJoints) as SourceJoint[];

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
  const mean = Object.fromEntries(
    (Object.keys(cmuJoints) as SourceJoint[]).map((j) => [j, new THREE.Vector3()]),
  ) as Record<SourceJoint, THREE.Vector3>;
  let floor = Infinity; // in scaled source units: y * scale - clearance
  for (let s = 0; s <= window; s += 1 / 30) {
    pose(s);
    samples.push(p("hips"));
    for (const j of joints) mean[j].add(p(j));
    for (const j of feet) floor = Math.min(floor, p(j).y * scale - charLowest);
    for (const [j, r] of Object.entries(radius) as Array<[SourceJoint, number]>)
      floor = Math.min(floor, p(j).y * scale - r);
  }
  for (const j of joints) mean[j].divideScalar(samples.length);
  // Per-frame contact height (scaled source units), as in the window pass.
  const contact = () => {
    let f = Infinity;
    for (const j of feet) f = Math.min(f, current[j].y * scale - charLowest);
    for (const [j, r] of Object.entries(radius) as Array<[SourceJoint, number]>)
      f = Math.min(f, current[j].y * scale - r);
    return f;
  };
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
  // Per-frame joint positions, averaged over the smoothing window.
  const current = Object.fromEntries(joints.map((j) => [j, new THREE.Vector3()])) as Record<
    SourceJoint,
    THREE.Vector3
  >;
  const q = (j: SourceJoint) => current[j].clone();
  const dir = (from: SourceJoint, to: SourceJoint) =>
    q(to).sub(q(from)).applyQuaternion(turn);
  character.reset();
  const curls = fingerCurls(character.group);

  return (time: number) => {
    character.reset();
    const n = smooth > 0 ? 7 : 1;
    for (const j of joints) current[j].set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      pose(n === 1 ? time : time + smooth * (i / (n - 1) - 0.5));
      for (const j of joints) current[j].add(p(j));
    }
    for (const j of joints) current[j].divideScalar(n);
    if (amplitude !== 1)
      for (const j of joints) current[j].sub(mean[j]).multiplyScalar(amplitude).add(mean[j]);
    if (options.plant) {
      const dy = (contact() - floor) / scale;
      for (const j of joints) current[j].y -= dy;
    }
    const hips = q("hips");
    if (options.inPlace) {
      hips.x = centre.x;
      hips.z = centre.z;
    }
    // The group's floor offset (x/z) places extra performers side by side.
    const at = toCharacter(hips).add(new THREE.Vector3(character.group.position.x, 0, character.group.position.z));
    b.hips!.position.copy(b.hips!.parent!.worldToLocal(at));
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
    if (options.handContact) {
      character.group.updateMatrixWorld(true);
      const src = pelvisFrame(q("leftHip"), q("rightHip"), q("chest"), q("leftKnee"));
      const dst = pelvisFrame(world(b.leftHip!), world(b.rightHip!), world(b.chest ?? b.spine!), world(b.leftKnee!));
      for (const s of ["left", "right"] as const) {
        const wristBone = b[`${s}Wrist`], elbowBone = b[`${s}Elbow`], shoulderBone = b[`${s}Shoulder`];
        if (!wristBone || !elbowBone || !shoulderBone) continue;
        const hand = q(`${s}Wrist`);
        const distance =
          Math.min(
            segmentDistance(hand, q("hips"), q("chest")),
            segmentDistance(hand, q("leftHip"), q("leftKnee")),
            segmentDistance(hand, q("rightHip"), q("rightKnee")),
          ) / src.width;
        const weight = 1 - THREE.MathUtils.smoothstep(distance, CONTACT_NEAR, CONTACT_FAR);
        if (weight <= 0) continue;
        // Source positions are in source space; the frame mapping absorbs the
        // turn and scale because both frames are built in their own spaces.
        // A hand at waist height grips the side of the hip. Extracted motion
        // often has it drift half a hip width in front of the belly (depth is
        // the weakest axis of monocular capture), which reads as a hand
        // floating off the body; hands on the thighs (below the hips) keep
        // their forward offset.
        const mapped = mapPoint(hand, src, dst);
        const local = mapped.clone().sub(dst.origin);
        const height = local.dot(dst.y) / dst.width, forward = -local.dot(dst.z) / dst.width;
        if (forward > 0) mapped.addScaledVector(dst.z, forward * dst.width * THREE.MathUtils.smoothstep(height, 0, 0.6));
        const target = world(wristBone).lerp(mapped, weight);
        reach(shoulderBone, elbowBone, wristBone, target);
      }
    }
    for (const { bone, rotation } of curls) bone.quaternion.multiply(rotation);
    character.group.updateMatrixWorld(true);
  };
}
