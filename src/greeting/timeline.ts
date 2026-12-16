import { Vector3 } from "three";
export const fps = 24,
  duration = 17;
export const cuts = [0, 5, 10, 13] as const;
export const shotAt = (t: number) =>
  t < cuts[1] ? 0 : t < cuts[2] ? 1 : t < cuts[3] ? 2 : 3;
export function ease(t: number, a: number, b: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}
export const handle = new Vector3(0.11, 0.94, 0.33);
export function blocking(t: number, maya: boolean) {
  // Each foot advances on alternate steps. Midpoint travel is linear except for start and stop.
  const steps = 6,
    phase = Math.max(
      0,
      Math.min(steps, (t - (maya ? 9.6 : 0)) / (maya ? 0.49 : 0.51)),
    );
  const from = maya
    ? new Vector3(-1.48, 0, -2.87)
    : new Vector3(-1.48, 0, -2.04);
  const to = maya ? new Vector3(-1.24, 0, -0.24) : new Vector3();
  const stride = to
    .clone()
    .sub(from)
    .divideScalar(steps - 1);
  const travel = Math.atan2(stride.x, stride.z);
  const progress =
    phase < 1
      ? phase * 0.5
      : phase > steps - 1
        ? steps - 1 - (steps - phase) * 0.5
        : phase - 0.5;
  const turn = maya ? ease(t, 11.75, 13.35) : ease(t, 9.12, 10.65);
  const yaw = maya
    ? travel + turn * 0.94
    : travel - 0.22 * ease(t, 2.7, 3.4) - 1.53 * turn;
  const walk = Math.min(1, phase, steps - phase);
  const root = from.clone().addScaledVector(stride, progress);
  const foot = (side: number) => {
    const n =
      2 * Math.floor((phase + (side === 1 ? 1 : 0)) / 2) - (side === 1 ? 1 : 0);
    const u = ease(phase, n, n + 1);
    const distance =
      Math.max(0, n - 1) * (1 - u) + Math.min(steps - 1, n + 1) * u;
    const lift = Math.sin(u * Math.PI);
    return from
      .clone()
      .addScaledVector(stride, distance)
      .add(
        new Vector3(side * 0.096, 0.087 + 0.08 * lift, -0.025).applyAxisAngle(
          new Vector3(0, 1, 0),
          yaw,
        ),
      );
  };
  return {
    root,
    yaw,
    turn,
    foot,
    swing: Math.sin(phase * Math.PI) * walk,
    drop: 0.014 + 0.032 * walk * Math.cos(phase * Math.PI) ** 2,
  };
}
