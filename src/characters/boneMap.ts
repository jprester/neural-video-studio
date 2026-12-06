import { Bone, Object3D } from "three";
export const jointAliases = {
  hips: "Hips",
  spine: "Spine",
  chest: "Spine2",
  neck: "Neck",
  head: "Head",
  headTop: "HeadTop_End",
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
} as const;
export type Joint = keyof typeof jointAliases;
export const joints = Object.keys(jointAliases) as Joint[];
export const requiredJoints: Joint[] = [
  "hips",
  "head",
  "leftShoulder",
  "leftElbow",
  "leftWrist",
  "rightShoulder",
  "rightElbow",
  "rightWrist",
  "leftHip",
  "leftKnee",
  "leftAnkle",
  "rightHip",
  "rightKnee",
  "rightAnkle",
];
export type BoneMap = Partial<Record<Joint, Bone>>;
export function normalizeBoneName(name: string) {
  return name
    .replace(/^.*:/, "")
    .replace(/^mixamorig\d*[_:]?/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}
export function mapHumanoid(
  root: Object3D,
  overrides: Partial<Record<Joint, string>> = {},
): BoneMap {
  const bones: Bone[] = [];
  root.traverse((o) => {
    if (o instanceof Bone) bones.push(o);
  });
  const result: BoneMap = {};
  for (const joint of joints) {
    // FBXLoader may nest same-name helper bones for a bone shared by multiple
    // skin clusters. Only the outer transform represents the animation joint.
    const distinct = bones.filter(
      (b) =>
        !(
          b.parent instanceof Bone &&
          normalizeBoneName(b.parent.name) === normalizeBoneName(b.name)
        ),
    );
    const aliases = distinct.filter(
      (b) =>
        normalizeBoneName(b.name) === normalizeBoneName(jointAliases[joint]),
    );
    const matches = overrides[joint]
      ? distinct.filter((b) => b.name === overrides[joint])
      : aliases.length
        ? aliases
        : distinct.filter(
            (b) => normalizeBoneName(b.name) === normalizeBoneName(joint),
          );
    if (matches.length > 1)
      throw new Error(
        `Ambiguous ${joint}: ${matches.map((b) => b.name).join(", ")}; provide an explicit bone mapping`,
      );
    if (matches[0]) result[joint] = matches[0];
  }
  const missing = requiredJoints.filter((j) => !result[j]);
  if (missing.length)
    throw new Error(`Missing humanoid bones: ${missing.join(", ")}`);
  return result;
}
