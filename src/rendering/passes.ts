import * as THREE from "three";
import type { Joint } from "../characters/boneMap";

// Control passes rendered from the exact scene state, for neural renderers
// that normally estimate these signals from video (pose detectors, SAM masks,
// monocular depth). Conventions follow the consuming model's own preprocessing.

export const passNames = [
  "rgb",
  "mask",
  "depth",
  "scailPose",
  "scailPoseMask",
] as const;
export type PassName = (typeof passNames)[number];

// --- SCAIL-2 / SCAIL-Pose conventions (zai-org/SCAIL-Pose, NLFPoseExtract) ---
// COCO-style slots built from SMPL joints: 0 head, 1 neck, 2-4 right arm,
// 5-7 left arm, 8-10 right leg, 11-13 left leg. Eye/ear slots 14-17 are never
// populated upstream, so their limbs are skipped there too.
export const scailSlots: Array<Joint | "headCenter"> = [
  "headCenter",
  "neck",
  "rightShoulder",
  "rightElbow",
  "rightWrist",
  "leftShoulder",
  "leftElbow",
  "leftWrist",
  "rightHip",
  "rightKnee",
  "rightAnkle",
  "leftHip",
  "leftKnee",
  "leftAnkle",
];
// limb_seq order; the limb index selects the palette entry.
export const scailLimbs: Array<[number, number]> = [
  [1, 2],
  [1, 5],
  [2, 3],
  [3, 4],
  [5, 6],
  [6, 7],
  [1, 8],
  [8, 9],
  [9, 10],
  [1, 11],
  [11, 12],
  [12, 13],
  [1, 0],
];
// _palettes_255: pastel (P0) and saturated (P1). A single person uses P1.
export const scailPalettes: number[][][] = [
  [
    [255, 150, 150],
    [180, 230, 240],
    [255, 180, 140],
    [255, 215, 150],
    [160, 200, 255],
    [100, 120, 255],
    [200, 255, 100],
    [100, 255, 100],
    [140, 255, 180],
    [120, 140, 255],
    [180, 90, 255],
    [190, 120, 255],
    [210, 210, 210],
  ],
  [
    [255, 20, 20],
    [0, 230, 255],
    [255, 60, 0],
    [255, 110, 0],
    [0, 130, 255],
    [0, 70, 255],
    [160, 255, 40],
    [0, 255, 50],
    [0, 255, 100],
    [0, 0, 255],
    [80, 0, 255],
    [160, 0, 255],
    [130, 130, 130],
  ],
];
// Per-person track colors (RGB) used by SAM3 tracks, sorted left to right.
export const personColors: Array<[number, number, number]> = [
  [0, 0, 255],
  [255, 0, 0],
  [0, 255, 0],
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 0],
];
export const scailRadius = 0.0215; // 21.5 NLF units (mm) in meters

export function scailPalette(person: number, persons: number) {
  return scailPalettes[(person + (persons === 1 ? 1 : 0)) % 2]!;
}
// Upstream limb albedo: c / 300 + 0.15 per channel.
export function scailAlbedo(rgb: number[]) {
  return rgb.map((c) => c / 300 + 0.15) as [number, number, number];
}
// Upstream depth fade uses the per-frame joint depth range in camera space.
export function scailDepthRange(depths: number[]) {
  const min = Math.min(...depths),
    max = Math.max(...depths);
  return { near: Math.max(min, 0.1), far: Math.min(max + 6, 20) };
}

// Inverse-depth (disparity-like) normalization, bright = near, matching the
// convention of monocular depth estimators used as video-model control.
export function inverseDepth(z: number, near: number, far: number) {
  const v = (1 / z - 1 / far) / (1 / near - 1 / far);
  return Math.min(1, Math.max(0, v));
}

// Camera azimuth around the subject: static, or a smooth eased arc.
export function orbitAngle(
  t: number,
  duration: number,
  degrees: number,
): number {
  const u = Math.min(1, Math.max(0, t / duration));
  const eased = u * u * (3 - 2 * u);
  return THREE.MathUtils.degToRad(degrees * (eased - 0.5));
}

const skinnedChunks = {
  pars: "#include <common>\n#include <skinning_pars_vertex>",
  main: "#include <skinbase_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>",
};

export function depthMaterial(near: number, far: number) {
  return new THREE.ShaderMaterial({
    uniforms: { near: { value: near }, far: { value: far } },
    vertexShader: `${skinnedChunks.pars}
      varying float vDepth;
      void main() {
        ${skinnedChunks.main}
        vDepth = -mvPosition.z; }`,
    fragmentShader: `uniform float near; uniform float far; varying float vDepth;
      void main() {
        float v = clamp((1.0 / vDepth - 1.0 / far) / (1.0 / near - 1.0 / far), 0.0, 1.0);
        gl_FragColor = vec4(vec3(v), 1.0); }`,
  });
}

export function flatMaterial(rgb: number[]) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(
      rgb[0]! / 255,
      rgb[1]! / 255,
      rgb[2]! / 255,
      THREE.SRGBColorSpace,
    ),
    toneMapped: false,
  });
}

// SCAIL capsule shading: diffuse 0.3 + 0.7 n.l with the light along the view
// axis, Blinn-Phong specular^32 * 0.5, then a linear depth fade.
function scailMaterial(albedo: [number, number, number], order: number) {
  return new THREE.ShaderMaterial({
    // Coincident capsule caps at shared joints: earlier limbs win ties, like
    // the upstream first-hit raymarch, instead of z-fighting.
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: order,
    uniforms: {
      albedo: { value: new THREE.Vector3(...albedo) },
      near: { value: 0.1 },
      far: { value: 20 },
    },
    vertexShader: `varying vec3 vNormal; varying float vDepth;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal); vDepth = -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 albedo; uniform float near; uniform float far;
      varying vec3 vNormal; varying float vDepth;
      void main() { float ndl = max(normalize(vNormal).z, 0.0);
        float fade = clamp(1.0 - (vDepth - near) / (far - near), 0.0, 1.0);
        vec3 c = (albedo * (0.3 + 0.7 * ndl) + vec3(0.5 * pow(ndl, 32.0))) * fade;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`,
  });
}

// Capsule skeleton for one person; update() places limbs between world points.
export function createScailSkeleton(person: number, persons: number) {
  const group = new THREE.Group();
  const palette = scailPalette(person, persons);
  const shaded = scailLimbs.map((_, i) =>
    scailMaterial(scailAlbedo(palette[i]!), i),
  );
  const flat = flatMaterial(personColors[person % personColors.length]!);
  const limbs = scailLimbs.map((_, i) => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
      new THREE.BufferGeometry(),
      shaded[i]!,
    );
    group.add(mesh);
    return mesh;
  });
  const up = new THREE.Vector3(0, 1, 0);
  function update(
    points: THREE.Vector3[],
    camera: THREE.Camera,
    mode: "shaded" | "flat",
  ) {
    const view = camera.matrixWorldInverse;
    const range = scailDepthRange(
      points.map((p) => -p.clone().applyMatrix4(view).z),
    );
    scailLimbs.forEach(([a, b], i) => {
      const start = points[a]!,
        end = points[b]!,
        mesh = limbs[i]!;
      const direction = end.clone().sub(start);
      const length = Math.max(direction.length(), 1e-6);
      mesh.position.copy(start).add(end).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(up, direction.normalize());
      // Rebuild rather than scale, so the hemispherical caps stay round.
      mesh.geometry.dispose();
      mesh.geometry = new THREE.CapsuleGeometry(scailRadius, length, 8, 16);
      mesh.material = mode === "flat" ? flat : shaded[i]!;
      if (mode === "shaded") {
        shaded[i]!.uniforms.near!.value = range.near;
        shaded[i]!.uniforms.far!.value = range.far;
      }
    });
    group.updateMatrixWorld(true);
  }
  return { group, update };
}
