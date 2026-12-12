import * as THREE from "three";
import { createStudio, ROOM } from "../scenes/studio";
import { cameraAt, lensFov, type CameraMove, type CameraPath } from "../cinematography/moves";
import { loadRig, normalizedCharacter, bindClip } from "../characters/skinned";
import { dressProxy } from "../characters/enhancedProxy";
import { joints } from "../characters/boneMap";
import { nativeMotion, proceduralMotion } from "../animation/skinnedMotion";
import { bvhMotion } from "../animation/bvhMotion";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import { frameTime } from "../timeline/time";
import type { SkeletonFrame } from "../evaluation/types";
import { evaluateDance } from "../animation/stepTouch";
import {
  createScailSkeleton,
  depthMaterial,
  flatMaterial,
  personColors,
  scailSlots,
  type PassName,
} from "./passes";
export interface ReferenceOptions {
  character: string;
  proxyCast?: string[];
  animation: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  bpm: number;
  fitModes?: Array<"native" | "procedural">;
  /** Camera move over the shot (src/cinematography/moves.ts); static by default. */
  cameraPath?: CameraPath;
  /** Orbit size in degrees (the orbit's `cameraAmount`). */
  orbitDegrees?: number;
  /** Move size (see CameraMove.amount); orbits fall back to orbitDegrees. */
  cameraAmount?: number;
  /** Fractions of the shot when the move starts and ends. */
  cameraFrom?: number;
  cameraTo?: number;
  /** Full-frame focal length in mm (default ≈ 42 mm, a 32° vertical view).
   * The framing fit keeps the subject size, so a long lens stands farther
   * back and flattens the room behind the dancers. */
  lens?: number;
  /** "full" (default) frames the whole motion envelope; "medium" frames the
   * upper body (aim at the chest from 42% of the full distance, camera raised
   * to about eye level). */
  framing?: "full" | "medium" | "closeup" | "legs";
  /** Camera height above the floor in metres, keeping its horizontal distance
   * (e.g. 0.4 for a low angle that shows squat depth). Legs framing: 0.35. */
  cameraHeight?: number;
  /** Camera distance as a fraction of the framing's own (0.7 = closer). */
  distance?: number;
  /** Camera tilt above the horizon, degrees (looks down at the subject). */
  elevation?: number;
  /** Turn the camera around the performer (degrees, + = toward her right). */
  azimuth?: number;
  /** BVH: keep the lowest body point on the floor every frame. */
  plant?: boolean;
  /** BVH: scale motion about its mean pose (1 = as extracted). */
  amplitude?: number;
  /** BVH: keep hands that touch the body (hips, thighs) on the rig's body. */
  handContact?: boolean;
  /** Seconds into a .bvh source clip where the shot starts. */
  animationStart?: number;
  /** BVH playback rate (1 = as captured). */
  animationSpeed?: number;
  /** BVH motion smoothing window in seconds. */
  animationSmooth?: number;
  /** Remove a .bvh clip's horizontal travel (dance in place). */
  inPlace?: boolean;
  /** More performers (rgb passes only): the same rig, each with its own .bvh
   * motion, placed at x/z metres from the main performer (+x = screen right,
   * +z = toward the camera). The camera frames everyone. */
  extras?: ExtraPerformer[];
  /** RGB pass without the performers (the camera still frames them): an empty
   * room to make a production's look image from. */
  emptyStage?: boolean;
}
export interface ExtraPerformer {
  animation: string;
  x: number;
  z?: number;
  animationStart?: number;
  animationSpeed?: number;
}
export async function createRealisticRenderer(
  canvas: HTMLCanvasElement,
  options: ReferenceOptions,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(options.width, options.height, false);
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = createStudio();
  const character = normalizedCharacter(await loadRig(options.character));
  scene.add(character.group);
  const rigs = [character];
  // .bvh motion capture (e.g. CMU) is retargeted by segment direction; FBX
  // clips (Mixamo) bind natively.
  let native: (time: number) => void;
  let clip: { name: string; duration: number; tracks: unknown[] };
  const bvhClip = /\.bvh(?:\?|$)/i.test(options.animation);
  if (bvhClip) {
    const bvh = await new BVHLoader().loadAsync(options.animation);
    clip = bvh.clip;
    native = bvhMotion(character, bvh, {
      start: options.animationStart ?? 0,
      speed: options.animationSpeed ?? 1,
      smooth: options.animationSmooth ?? 0,
      window: options.frames / options.fps,
      inPlace: options.inPlace ?? false,
      plant: options.plant ?? false,
      amplitude: options.amplitude ?? 1,
      handContact: options.handContact ?? false,
    });
  } else {
    const source = await loadRig(options.animation);
    const sourceClip = source.clips[0];
    if (!sourceClip || sourceClip.duration < 0.1)
      throw new Error("Animation is a static pose, not a motion clip");
    const bound = bindClip(character, source, sourceClip);
    clip = bound;
    native = nativeMotion(character, bound);
  }
  const procedural = proceduralMotion(character);
  const extras: { group: THREE.Object3D; motion: (time: number) => void }[] = [];
  for (const extra of options.extras ?? []) {
    const performer = normalizedCharacter(await loadRig(options.character));
    performer.group.position.set(extra.x, 0, extra.z ?? 0);
    scene.add(performer.group);
    rigs.push(performer);
    extras.push({
      group: performer.group,
      motion: bvhMotion(performer, await new BVHLoader().loadAsync(extra.animation), {
        start: extra.animationStart ?? 0,
        speed: extra.animationSpeed ?? 1,
        smooth: options.animationSmooth ?? 0,
        window: options.frames / options.fps,
        inPlace: options.inPlace ?? false,
        plant: options.plant ?? false,
        amplitude: options.amplitude ?? 1,
        handContact: options.handContact ?? false,
      }),
    });
  }
  const evaluate = (frame: number, mode: "native" | "procedural") => {
    const time = frameTime(frame, options.fps);
    if (mode === "native") native(time);
    else procedural(time, options.bpm);
    for (const e of extras) e.motion(time);
  };
  // Everyone on stage: the main performer plus the extras.
  const performers = [character.group, ...extras.map((e) => e.group)];
  const castBox = () => {
    const box = new THREE.Box3().makeEmpty();
    for (const g of performers) box.union(new THREE.Box3().setFromObject(g, true));
    return box;
  };
  const bounds = new THREE.Box3().makeEmpty();
  const sampleBoxes: THREE.Box3[] = [];
  // Fit one stationary camera to BOTH complete motion envelopes, including hair,
  // hands and feet. Never fit separately per frame or hide out-of-frame joints.
  for (const mode of options.fitModes || (["native", "procedural"] as const))
    for (let frame = 0; frame < options.frames; frame++) {
      evaluate(frame, mode);
      const box = castBox();
      sampleBoxes.push(box);
      bounds.union(box);
    }
  // Retargeted motion is grounded from joint positions, which can't know how
  // thick this character's body is: floor moves (bridges, side-lying) floated
  // a few centimetres. Drop the whole performance so its lowest mesh point over
  // the shot touches the floor. Standing clips already sit within a few
  // millimetres, so they are left untouched.
  if (bvhClip && Math.abs(bounds.min.y) > 0.02) {
    const drop = new THREE.Vector3(0, -bounds.min.y, 0);
    for (const g of performers) g.position.add(drop);
    for (const box of sampleBoxes) box.translate(drop);
    bounds.translate(drop);
  }
  // Accessories must not change camera fitting or floor correction.
  if (options.proxyCast) {
    if (options.proxyCast.length !== rigs.length)
      throw new Error("Enhanced previs needs one cast name per performer");
    options.proxyCast.forEach((role, i) => dressProxy(rigs[i]!, role));
  }
  const center = bounds.getCenter(new THREE.Vector3()),
    size = bounds.getSize(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(
    options.lens ? lensFov(options.lens) : 32,
    options.width / options.height,
    0.1,
    50,
  );
  const distance =
    Math.max(
      size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.83),
      size.x /
        (2 *
          Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) *
          camera.aspect *
          0.85),
    ) +
    size.z / 2;
  camera.position.set(center.x, center.y, center.z + distance);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  // Refine from actual sampled bounds, instead of combining the nearest depth
  // of one pose with the height of another. Keep a shared 85% envelope margin.
  for (let iteration = 0; iteration < 6; iteration++) {
    let vertical = 0,
      horizontal = 0;
    for (const box of sampleBoxes)
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) {
            const p = new THREE.Vector3(x, y, z).project(camera);
            vertical = Math.max(vertical, Math.abs(p.y));
            horizontal = Math.max(horizontal, Math.abs(p.x));
          }
    const factor = Math.max(vertical / 0.85, horizontal / 0.9);
    camera.position.z = center.z + (camera.position.z - center.z) * factor;
    camera.updateMatrixWorld(true);
  }
  const medium = options.framing === "medium" || options.framing === "closeup";
  const closeup = options.framing === "closeup";
  // Legs: a low camera close on legs and feet (legwork), aimed at the shins.
  const legs = options.framing === "legs";
  // Close-ups aim at the upper chest and come about half as close again.
  const aim = medium
    ? center.clone().add(new THREE.Vector3(0, size.y * (closeup ? 0.33 : 0.3), 0))
    : legs
      ? center.clone().add(new THREE.Vector3(0, -size.y * 0.22, 0))
      : center.clone();
  const baseOffset = camera.position
    .clone()
    .sub(center)
    .multiplyScalar((closeup ? 0.3 : medium ? 0.42 : legs ? 0.5 : 1) * (options.distance ?? 1));
  // Medium shots: camera near eye level, tilted down to the chest. A level
  // camera at chest height looks up at the face, which reads as a downcast
  // gaze in neural renders.
  if (medium) baseOffset.y += size.y * 0.1;
  // Elevation: swing the camera up around the aim point, keeping its distance.
  // Floor moves need it: at floor level nothing tells SCAIL there is a floor,
  // and lying performers render levitating (session 5).
  if (options.elevation) {
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), baseOffset).normalize();
    baseOffset.applyAxisAngle(side, -THREE.MathUtils.degToRad(options.elevation));
  }
  // Azimuth: a three-quarter view keeps overlapping legs apart on floor moves
  // (a pure side view let SCAIL swap the kneeling leg, session 7).
  if (options.azimuth)
    baseOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(options.azimuth));
  const height = options.cameraHeight ?? (legs ? 0.35 : undefined);
  if (height !== undefined) baseOffset.y = height - aim.y;
  camera.position.copy(aim).add(baseOffset);
  camera.lookAt(aim);
  camera.updateMatrixWorld(true);
  const duration = options.frames / options.fps;
  // Push-ins rise toward the faces: to a medium shot's aim from a full shot,
  // a little further up from a medium one.
  const lift = new THREE.Vector3(0, legs ? 0 : size.y * (closeup ? 0.03 : medium ? 0.08 : 0.3), 0);
  const move: CameraMove = {
    path: options.cameraPath ?? "static",
    amount: options.cameraAmount ?? (options.cameraPath === "orbit" ? (options.orbitDegrees ?? 30) : undefined),
    from: options.cameraFrom,
    to: options.cameraTo,
  };
  function placeCamera(frame: number) {
    const { position, target } = cameraAt(frameTime(frame, options.fps) / duration, aim, baseOffset, move, lift);
    // Stay inside the room: a camera past a wall (e.g. a full shot from
    // behind, the back wall 3 m away) moves toward its target until inside.
    const margin = 0.15;
    let t = 1;
    const d = position.clone().sub(target);
    const fit = (p: number, lo: number, hi: number, dp: number, tp: number) => {
      if (p < lo + margin && dp < 0) t = Math.min(t, (lo + margin - tp) / dp);
      if (p > hi - margin && dp > 0) t = Math.min(t, (hi - margin - tp) / dp);
    };
    fit(position.x, ROOM.minX, ROOM.maxX, d.x, target.x);
    fit(position.z, ROOM.minZ, ROOM.maxZ, d.z, target.z);
    fit(position.y, -Infinity, ROOM.maxY, d.y, target.y);
    if (t < 1) position.copy(target).addScaledVector(d, Math.max(0.05, t));
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
  }
  // Control passes: same character state and camera, different shading.
  const studioObjects = scene.children.filter((o) => !performers.includes(o));
  const background = scene.background;
  const black = new THREE.Color(0, 0, 0);
  const maskMaterial = flatMaterial(personColors[0]!);
  const toCamera = center.distanceTo(camera.position);
  // Full framing keeps the original near plane (benchmark passes stay
  // byte-identical). Close medium shots would clamp it to 0.1 m and crush the
  // performer into the darkest few percent, so they use the envelope's
  // closest point instead.
  const depthPass = depthMaterial(
    medium || legs
      ? Math.max(0.1, bounds.distanceToPoint(camera.position) * 0.9)
      : Math.max(0.1, toCamera - size.z * 2),
    toCamera + 12,
  );
  const skeletonScene = new THREE.Scene();
  skeletonScene.background = black;
  const skeleton = createScailSkeleton(0, 1);
  skeletonScene.add(skeleton.group);
  function scailPoints() {
    const p = (j: keyof typeof character.bones) =>
      character.bones[j]!.getWorldPosition(new THREE.Vector3());
    return scailSlots.map((slot) => {
      if (slot !== "headCenter") return p(slot);
      const head = p("head");
      return character.bones.headTop ? head.lerp(p("headTop"), 0.25) : head;
    });
  }
  function renderPass(
    frame: number,
    mode: "native" | "procedural",
    pass: PassName,
  ) {
    if (pass === "rgb") return render(frame, mode);
    evaluate(frame, mode);
    placeCamera(frame);
    if (pass === "scailPose" || pass === "scailPoseMask") {
      skeleton.update(
        scailPoints(),
        camera,
        pass === "scailPose" ? "shaded" : "flat",
      );
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.render(skeletonScene, camera);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      return null;
    }
    const hidden = pass === "mask" ? studioObjects : [];
    for (const o of hidden) o.visible = false;
    scene.background = black;
    scene.overrideMaterial = pass === "mask" ? maskMaterial : depthPass;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(scene, camera);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    scene.overrideMaterial = null;
    scene.background = background;
    for (const o of hidden) o.visible = true;
    return null;
  }
  function projectRig(rig: typeof character) {
    const values: SkeletonFrame["joints"] = {};
    for (const joint of joints) {
      const bone = rig.bones[joint];
      if (!bone) continue;
      const world = bone.getWorldPosition(new THREE.Vector3());
      const p = world.clone().project(camera);
      values[joint] = {
        world: world.toArray(),
        image: [(p.x + 1) / 2, (1 - p.y) / 2, p.z],
      };
    }
    return values;
  }
  function render(frame: number, mode: "native" | "procedural"): SkeletonFrame {
    evaluate(frame, mode);
    placeCamera(frame);
    const box = new THREE.Box3().setFromObject(character.group, true);
    let minY = Infinity,
      maxY = -Infinity;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(camera);
          minY = Math.min(minY, (1 - p.y) / 2);
          maxY = Math.max(maxY, (1 - p.y) / 2);
        }
    if (options.emptyStage) for (const g of performers) g.visible = false;
    renderer.render(scene, camera);
    if (options.emptyStage) for (const g of performers) g.visible = true;
    const pose =
      mode === "procedural"
        ? evaluateDance(frameTime(frame, options.fps), options.bpm)
        : null;
    return {
      frame,
      time: frameTime(frame, options.fps),
      joints: projectRig(character),
      ...(extras.length ? { extraJoints: rigs.slice(1).map(projectRig) } : {}),
      bounds: { min: box.min.toArray(), max: box.max.toArray() },
      occupancy: maxY - minY,
      floorMin: box.min.y,
      ...(pose
        ? {
            footContacts: {
              left: pose.left[1] < 1e-10,
              right: pose.right[1] < 1e-10,
              source:
                "Explicit procedural foot targets, not pose-detector inference",
            },
          }
        : {}),
    };
  }
  return {
    render,
    renderPass,
    info: {
      ...character.info,
      clipName: clip.name,
      clipDuration: clip.duration,
      clipTracks: clip.tracks.length,
      camera: {
        position: camera.position.toArray(),
        target: center.toArray(),
        fov: camera.fov,
        aspect: camera.aspect,
        near: camera.near,
        far: camera.far,
        path: options.cameraPath ?? "static",
        orbitDegrees:
          options.cameraPath === "orbit" ? (options.orbitDegrees ?? 30) : 0,
        depthRange: {
          near: depthPass.uniforms.near!.value,
          far: depthPass.uniforms.far!.value,
          encoding: "inverse depth, white = near",
        },
      },
      motionEnvelope: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    },
  };
}
