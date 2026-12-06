import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mapHumanoid, normalizeBoneName, type Joint } from "./boneMap";
export async function loadRig(
  url: string,
  overrides: Partial<Record<Joint, string>> = {},
) {
  const manager = new THREE.LoadingManager();
  const ready = new Promise<void>((resolve) => {
    manager.onLoad = resolve;
  });
  const missing: string[] = [];
  manager.onError = (value) => missing.push(value);
  const loaded = /\.fbx(?:\?|$)/i.test(url)
    ? await new FBXLoader(manager).loadAsync(url)
    : await new GLTFLoader(manager).loadAsync(url);
  const root = loaded instanceof THREE.Object3D ? loaded : loaded.scene;
  const clips = loaded.animations;
  // Wait for embedded/external textures, not merely the geometry response.
  await ready;
  root.updateMatrixWorld(true);
  return {
    root,
    clips,
    bones: mapHumanoid(root, overrides),
    missingTextures: missing,
  };
}
export type LoadedRig = Awaited<ReturnType<typeof loadRig>>;
export function normalizedCharacter(asset: LoadedRig, height = 1.75) {
  const group = new THREE.Group();
  group.add(asset.root);
  const box = new THREE.Box3().setFromObject(group, true);
  const size = box.getSize(new THREE.Vector3());
  if (size.y <= 0) throw new Error("Empty character mesh");
  group.scale.setScalar(height / size.y);
  group.updateMatrixWorld(true);
  box.setFromObject(group, true);
  group.position.set(
    -(box.min.x + box.max.x) / 2,
    -box.min.y,
    -(box.min.z + box.max.z) / 2,
  );
  group.updateMatrixWorld(true);
  let skinnedMeshes = 0,
    textures = 0;
  asset.root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (o instanceof THREE.SkinnedMesh) skinnedMeshes++;
      for (const material of Array.isArray(o.material)
        ? o.material
        : [o.material]) {
        if ("map" in material && material.map) textures++;
      }
    }
  });
  if (!skinnedMeshes) throw new Error("Character has no skinned meshes");
  if (asset.missingTextures.length)
    throw new Error(
      `Missing character textures: ${asset.missingTextures.join(", ")}`,
    );
  const rest = new Map<
    THREE.Bone,
    {
      position: THREE.Vector3;
      quaternion: THREE.Quaternion;
      scale: THREE.Vector3;
    }
  >();
  asset.root.traverse((o) => {
    if (o instanceof THREE.Bone)
      rest.set(o, {
        position: o.position.clone(),
        quaternion: o.quaternion.clone(),
        scale: o.scale.clone(),
      });
  });
  function reset() {
    for (const [bone, state] of rest) {
      bone.position.copy(state.position);
      bone.quaternion.copy(state.quaternion);
      bone.scale.copy(state.scale);
    }
    group.updateMatrixWorld(true);
  }
  return {
    group,
    ...asset,
    reset,
    rest,
    info: {
      height,
      skinnedMeshes,
      textures,
      boneNames: Object.fromEntries(
        Object.entries(asset.bones).map(([k, b]) => [k, b.name]),
      ),
    },
  };
}
export type Character = ReturnType<typeof normalizedCharacter>;
export function bindClip(
  character: Character,
  source: LoadedRig,
  clip: THREE.AnimationClip,
) {
  // Native Mixamo clips retain their rotations and timing. Canonical names let
  // namespace differences bind correctly without hard-coding a performer rig.
  const targets = new Map<string, THREE.Bone>();
  character.root.traverse((o) => {
    if (o instanceof THREE.Bone && !targets.has(normalizeBoneName(o.name)))
      targets.set(normalizeBoneName(o.name), o);
  });
  const sourceBones = new Map<string, THREE.Bone>();
  source.root.traverse((o) => {
    if (o instanceof THREE.Bone && !sourceBones.has(normalizeBoneName(o.name)))
      sourceBones.set(normalizeBoneName(o.name), o);
  });
  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const split = track.name.lastIndexOf("."),
      name = track.name.slice(0, split),
      property = track.name.slice(split + 1);
    const target = targets.get(normalizeBoneName(name)),
      from = sourceBones.get(normalizeBoneName(name));
    if (!target || !from) continue;
    const next = track.clone();
    next.name = `${target.name}.${property}`;
    if (property === "quaternion") {
      const sourceRest = from.quaternion.clone().invert(),
        targetRest = character.rest.get(target)!.quaternion;
      for (let i = 0; i < next.values.length; i += 4) {
        const q = new THREE.Quaternion().fromArray(next.values, i);
        q.premultiply(sourceRest)
          .premultiply(targetRest)
          .normalize()
          .toArray(next.values, i);
      }
    } else if (property === "position") {
      const ratio =
        character.bones.leftKnee!.position.length() /
        source.bones.leftKnee!.position.length();
      for (let i = 0; i < next.values.length; i += 3) {
        next.values[i] =
          target.position.x + (next.values[i]! - from.position.x) * ratio;
        next.values[i + 1] =
          target.position.y + (next.values[i + 1]! - from.position.y) * ratio;
        next.values[i + 2] =
          target.position.z + (next.values[i + 2]! - from.position.z) * ratio;
      }
    }
    tracks.push(next);
  }
  if (!tracks.length)
    throw new Error("Animation has no compatible bone tracks");
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
