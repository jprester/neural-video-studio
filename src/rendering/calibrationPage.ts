import * as THREE from "three";
import { createStudio } from "../scenes/studio";
import {
  loadRig,
  normalizedCharacter,
  type Character,
} from "../characters/skinned";
import { normalizeBoneName, joints } from "../characters/boneMap";
import { proceduralMotion } from "../animation/skinnedMotion";
import {
  calibrationCamera,
  type CameraSpec,
  type CalibrationCase,
} from "../evaluation/lateralCalibration";
import { frameTime } from "../timeline/time";
import type { SkeletonFrame } from "../evaluation/types";
interface Options {
  character: string;
  camera: CameraSpec;
  width: number;
  height: number;
  fps: number;
}
declare global {
  interface Window {
    lateralCalibration?: {
      init(options: Options): Promise<unknown>;
      render(
        frame: number,
        c: CalibrationCase,
      ): { png: string; skeleton: SkeletonFrame };
    };
  }
}
const canvas = document.getElementById("capture") as HTMLCanvasElement;
let character: Character,
  evaluate: ReturnType<typeof proceduralMotion>,
  options: Options,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  basePosition: THREE.Vector3;
const upperSpineRest = new Map<THREE.Bone, THREE.Vector3>();
window.lateralCalibration = {
  async init(input) {
    options = input;
    renderer = new THREE.WebGLRenderer({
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
    scene = createStudio();
    character = normalizedCharacter(await loadRig(options.character));
    basePosition = character.group.position.clone();
    scene.add(character.group);
    evaluate = proceduralMotion(character);
    for (const [bone, rest] of character.rest)
      if (/^spine\d*$/.test(normalizeBoneName(bone.name)))
        upperSpineRest.set(bone, rest.position.clone());
    return {
      ...character.info,
      spineBones: [...upperSpineRest.keys()].map((b) => b.name),
      scope:
        "Local calibration stress clips, not generation references or new choreography",
    };
  },
  render(frame, c) {
    // Reset the group translation before absolute-time IK; bone rest is reset by evaluate.
    character.group.position.copy(basePosition);
    character.group.updateMatrixWorld(true);
    evaluate(c.static ? 0 : frameTime(frame, options.fps), 126);
    const root = character.bones.hips!.getWorldPosition(new THREE.Vector3());
    character.group.position.x += root.x * (c.travel - 1);
    for (const [bone, position] of upperSpineRest)
      bone.position.copy(position).multiplyScalar(c.torso);
    character.group.updateMatrixWorld(true);
    const camera = calibrationCamera(options.camera, c),
      box = new THREE.Box3().setFromObject(character.group, true),
      values: SkeletonFrame["joints"] = {};
    for (const key of joints) {
      const bone = character.bones[key];
      if (!bone) continue;
      const world = bone.getWorldPosition(new THREE.Vector3()),
        p = world.clone().project(camera);
      values[key] = {
        world: world.toArray(),
        image: [(p.x + 1) / 2, (1 - p.y) / 2, p.z],
      };
    }
    const ys: number[] = [];
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z])
          ys.push(new THREE.Vector3(x, y, z).project(camera).y);
    renderer.render(scene, camera);
    return {
      png: canvas.toDataURL("image/png"),
      skeleton: {
        frame,
        time: frameTime(frame, options.fps),
        joints: values,
        bounds: { min: box.min.toArray(), max: box.max.toArray() },
        occupancy: (Math.max(...ys) - Math.min(...ys)) / 2,
        floorMin: box.min.y,
      },
    };
  },
};
