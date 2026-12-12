import {
  essential,
  poseIndices,
  type Landmark,
  type SkeletonFrame,
} from "./types";

export type Actor = { id: string; joints: SkeletonFrame["joints"] };
export interface Layout {
  width: number;
  height: number;
  references: Actor[];
}
export const confident = (p?: Landmark) =>
  !!p && p.visibility >= 0.5 && p.presence >= 0.5;
export function alignStill(layout: Layout, poses: Landmark[][]) {
  // This batch is front-facing with separated performers. Match screen order,
  // never detector order. Do not recenter or fit away translation or scale.
  const sorted = [...poses].sort(
    (a, b) => a[23]!.x + a[24]!.x - b[23]!.x - b[24]!.x,
  );
  const actors = [...layout.references].sort(
    (a, b) => a.joints.hips!.image[0] - b.joints.hips!.image[0],
  );
  const people = actors.map(({ id, joints }, i) => {
    const pose = poses.length === actors.length ? sorted[i] : undefined;
    const visible = essential.filter((j) => {
      const [x, y] = joints[j]!.image;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1;
    });
    const errors = visible.flatMap((name) => {
      const p = pose?.[poseIndices[name]!];
      if (!p || !confident(p)) return [];
      const [x, y] = joints[name]!.image;
      return [
        {
          name,
          pixels: Math.hypot(
            (p.x - x) * layout.width,
            (p.y - y) * layout.height,
          ),
        },
      ];
    });
    const distances = errors.map((e) => e.pixels).sort((a, b) => a - b);
    const median = distances.length
      ? (distances[Math.floor((distances.length - 1) / 2)]! +
          distances[Math.floor(distances.length / 2)]!) /
        2
      : null;
    const worst = distances.at(-1) ?? null;
    // Conservative experiment gate, in fractions of frame height.
    const status =
      visible.length < 10 ||
      errors.length < 10 ||
      median === null ||
      worst === null
        ? "REVIEW"
        : median > 0.04 * layout.height || worst > 0.1 * layout.height
          ? "FAIL"
          : "PASS";
    return { id, status, visible: visible.length, median, worst, errors };
  });
  const status = people.some((p) => p.status === "FAIL")
    ? "FAIL"
    : people.length && people.every((p) => p.status === "PASS")
      ? "PASS"
      : "REVIEW";
  return { status, detected: poses.length, expected: actors.length, people };
}
