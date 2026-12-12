export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
  presence: number;
}
export interface PoseFrame {
  frame: number;
  time: number;
  landmarks: Landmark[];
  worldLandmarks: Landmark[];
}
export interface JointSample {
  world: [number, number, number];
  image: [number, number, number];
}
export interface SkeletonFrame {
  frame: number;
  time: number;
  joints: Record<string, JointSample>;
  /** In the same order as the shot’s extras. */
  extraJoints?: Record<string, JointSample>[];
  bounds: { min: number[]; max: number[] };
  occupancy: number;
  floorMin: number;
  footContacts?: { left: boolean; right: boolean; source: string };
}
export const poseIndices: Record<string, number> = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftToe: 31,
  rightToe: 32,
};
export const essential = [
  "leftShoulder",
  "rightShoulder",
  "leftElbow",
  "rightElbow",
  "leftWrist",
  "rightWrist",
  "leftHip",
  "rightHip",
  "leftKnee",
  "rightKnee",
  "leftAnkle",
  "rightAnkle",
] as const;
export const connections: [string, string][] = [
  ["leftShoulder", "rightShoulder"],
  ["leftShoulder", "leftElbow"],
  ["leftElbow", "leftWrist"],
  ["rightShoulder", "rightElbow"],
  ["rightElbow", "rightWrist"],
  ["leftShoulder", "leftHip"],
  ["rightShoulder", "rightHip"],
  ["leftHip", "rightHip"],
  ["leftHip", "leftKnee"],
  ["leftKnee", "leftAnkle"],
  ["leftAnkle", "leftToe"],
  ["rightHip", "rightKnee"],
  ["rightKnee", "rightAnkle"],
  ["rightAnkle", "rightToe"],
];
