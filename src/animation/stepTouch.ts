import { beatAt } from '../timeline/time';
export type Point = [number, number, number];
const smooth = (t: number) => t * t * (3 - 2 * t);
// Eight beats: step right, touch left, step left, touch right, repeat.
// The support foot stays fixed while the moving foot follows a zero-velocity arc.
export function evaluateDance(time: number, bpm: number) {
  if (!Number.isFinite(time) || time < 0 || !Number.isFinite(bpm) || bpm <= 0) throw new Error('Invalid dance time or tempo');
  const beat = beatAt(time, bpm) % 8;
  const phase = Math.floor(beat) % 4;
  const u = beat % 1, s = smooth(u);
  const keys = [ [-0.16, 0.16], [-0.16, 0.60], [0.28, 0.60], [-0.16, 0.60], [-0.16, 0.16] ];
  const a = keys[phase]!, b = keys[phase + 1]!;
  const lift = 0.065 * Math.sin(Math.PI * u) ** 2;
  const leftMoves = phase === 1 || phase === 2;
  const left: Point = [a[0]! + (b[0]! - a[0]!) * s, leftMoves ? lift : 0, 0];
  const right: Point = [a[1]! + (b[1]! - a[1]!) * s, leftMoves ? 0 : lift, 0];
  const pelvis: Point = [(left[0] + right[0]) / 2, 0.94 - 0.035 * Math.sin(Math.PI * u) ** 2, 0];
  return { left, right, pelvis, armSwing: 0.25 * Math.sin(beat * Math.PI), beat };
}
export function knee(hip: Point, ankle: Point): Point {
  const dx = ankle[0] - hip[0], dy = ankle[1] - hip[1], dz = ankle[2] - hip[2];
  const d = Math.hypot(dx, dy, dz), length = 0.47;
  if (d > 2 * length + 1e-8) throw new Error('Leg target unreachable');
  return [(hip[0] + ankle[0]) / 2, (hip[1] + ankle[1]) / 2, (hip[2] + ankle[2]) / 2 + Math.sqrt(Math.max(0, length * length - d * d / 4))];
}
