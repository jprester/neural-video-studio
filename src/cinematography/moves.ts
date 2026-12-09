// Camera moves for shot previs. A shot's base framing (camera offset from the
// aim point, fitted to the whole motion envelope) is the anchor: a move starts
// or ends there, so the planned framing always appears in the shot. Moves are
// eased (smoothstep) over a window of the shot, so they can land on the music.
import * as THREE from "three";

export type CameraPath = "static" | "orbit" | "push" | "pull" | "crane" | "truck";
export interface CameraMove {
  path: CameraPath;
  /** Size of the move: orbit degrees (centred on the base view); push/pull the
   * fraction of the distance travelled (0.35 = 35% closer at the near end);
   * crane degrees of rise from the base view (negative lowers); truck metres
   * sideways (+ = toward screen right, centred on the base view). */
  amount?: number;
  /** Fractions of the shot when the move starts and ends (default 0 and 1). */
  from?: number;
  to?: number;
}
export const DEFAULT_AMOUNT: Record<CameraPath, number> = {
  static: 0,
  orbit: 30,
  push: 0.35,
  pull: 0.35,
  crane: 20,
  truck: 1,
};

/** Eased progress of the move at shot fraction u. */
export function moveProgress(u: number, move: CameraMove) {
  const from = move.from ?? 0;
  const to = move.to ?? 1;
  const v = THREE.MathUtils.clamp((u - from) / Math.max(1e-6, to - from), 0, 1);
  return v * v * (3 - 2 * v);
}

/** Camera position and target at shot fraction u, given the base framing.
 * `lift` is how far the aim rises at a medium shot's distance (0.42 of a full
 * shot's): push-ins and pull-backs tilt up toward the faces as they close in,
 * instead of ending on the dancers' middles. */
export function cameraAt(
  u: number,
  aim: THREE.Vector3,
  baseOffset: THREE.Vector3,
  move: CameraMove,
  lift = new THREE.Vector3(),
) {
  const amount = move.amount ?? DEFAULT_AMOUNT[move.path];
  const e = moveProgress(u, move);
  const offset = baseOffset.clone();
  const target = aim.clone();
  const up = new THREE.Vector3(0, 1, 0);
  // Screen-right direction for a camera looking along -offset.
  const right = new THREE.Vector3().crossVectors(up, offset).normalize();
  switch (move.path) {
    case "orbit":
      offset.applyAxisAngle(up, THREE.MathUtils.degToRad(amount * (e - 0.5)));
      break;
    case "push":
    case "pull": {
      const closer = amount * (move.path === "push" ? e : 1 - e);
      offset.multiplyScalar(1 - closer);
      target.addScaledVector(lift, Math.min(1, closer / 0.58));
      break;
    }
    case "crane":
      offset.applyAxisAngle(right, -THREE.MathUtils.degToRad(amount * e));
      break;
    case "truck":
      target.addScaledVector(right, amount * (e - 0.5));
      break;
  }
  return { position: target.clone().add(offset), target };
}

/** Vertical field of view (degrees) of a full-frame lens of `mm` focal length. */
export const lensFov = (mm: number) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));

/** Words for a hosted prompt describing the camera. */
export function describeCamera(move: CameraMove, lens?: number) {
  const amount = move.amount ?? DEFAULT_AMOUNT[move.path];
  const words: Record<CameraPath, string> = {
    static: "static camera",
    orbit: "the camera slowly orbiting around them",
    push: "the camera slowly pushing in closer",
    pull: "the camera slowly pulling back to reveal them",
    crane: amount >= 0 ? "the camera craning up and looking down at them" : "the camera craning down to a low angle",
    truck: "the camera tracking sideways past them",
  };
  const glass = lens === undefined ? "" : lens <= 28 ? ", wide-angle lens" : lens >= 70 ? ", long telephoto lens with a compressed, softly blurred background" : "";
  return words[move.path] + glass;
}
