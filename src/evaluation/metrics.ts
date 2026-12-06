import {
  essential,
  poseIndices,
  type PoseFrame,
  type SkeletonFrame,
} from "./types";
type P = [number, number];
type Points = Record<string, P>;
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const mean = (a: number[]) =>
  a.length ? a.reduce((s, n) => s + n, 0) / a.length : null;
const percentile = (a: number[], p: number) =>
  a.length
    ? [...a].sort((a, b) => a - b)[
        Math.min(a.length - 1, Math.floor(p * (a.length - 1)))
      ]!
    : null;
function normalized(p: Points) {
  if (!p.leftHip || !p.rightHip || !p.leftShoulder || !p.rightShoulder)
    return null;
  const root = mid(p.leftHip, p.rightHip),
    scale = dist(root, mid(p.leftShoulder, p.rightShoulder));
  if (scale < 1e-5) return null;
  return {
    root,
    scale,
    points: Object.fromEntries(
      Object.entries(p).map(([k, v]) => [
        k,
        [(v[0] - root[0]) / scale, (v[1] - root[1]) / scale] as P,
      ]),
    ),
  };
}
function posePoints(frame: PoseFrame, aspect: number, threshold: number) {
  return Object.fromEntries(
    Object.entries(poseIndices)
      .filter(
        ([, i]) =>
          frame.landmarks[i] &&
          Math.min(
            frame.landmarks[i]!.visibility,
            frame.landmarks[i]!.presence,
          ) >= threshold,
      )
      .map(([k, i]) => [
        k,
        [frame.landmarks[i]!.x * aspect, frame.landmarks[i]!.y] as P,
      ]),
  );
}
function referencePoints(frame: SkeletonFrame, aspect: number) {
  return Object.fromEntries(
    Object.entries(frame.joints).map(([k, v]) => [
      k,
      [v.image[0] * aspect, v.image[1]] as P,
    ]),
  );
}
export function interpolateTruth(
  frames: SkeletonFrame[],
  time: number,
): SkeletonFrame | null {
  if (
    !frames.length ||
    time < frames[0]!.time - 1e-6 ||
    time > frames.at(-1)!.time + 1e-6
  )
    return null;
  let low = 0,
    high = frames.length - 1;
  while (low < high) {
    const m = Math.floor((low + high) / 2);
    if (frames[m]!.time < time) low = m + 1;
    else high = m;
  }
  const b = frames[low]!,
    a = frames[Math.max(0, low - 1)]!,
    u = b.time === a.time ? 0 : (time - a.time) / (b.time - a.time);
  return {
    ...a,
    time,
    footContacts: u < 0.5 ? a.footContacts : b.footContacts,
    joints: Object.fromEntries(
      Object.keys(a.joints).map((k) => [
        k,
        {
          world: a.joints[k]!.world.map(
            (v, i) => v + (b.joints[k]!.world[i]! - v) * u,
          ) as [number, number, number],
          image: a.joints[k]!.image.map(
            (v, i) => v + (b.joints[k]!.image[i]! - v) * u,
          ) as [number, number, number],
        },
      ]),
    ),
  };
}
const chains = [
  ["leftShoulder", "leftElbow", "leftWrist"],
  ["rightShoulder", "rightElbow", "rightWrist"],
  ["leftHip", "leftKnee", "leftAnkle"],
  ["rightHip", "rightKnee", "rightAnkle"],
];
function angle(a: P, b: P, c: P) {
  const x: [number, number] = [a[0] - b[0], a[1] - b[1]],
    y: [number, number] = [c[0] - b[0], c[1] - b[1]];
  const length = Math.hypot(...x) * Math.hypot(...y);
  return length < 1e-8
    ? null
    : (Math.acos(
        Math.max(-1, Math.min(1, (x[0] * y[0] + x[1] * y[1]) / length)),
      ) *
        180) /
        Math.PI;
}
function proportionAdjusted(candidate: Points, reference: Points) {
  const out = { ...candidate };
  for (const [hip, other] of [
    ["leftHip", "rightHip"],
    ["leftShoulder", "rightShoulder"],
  ])
    if (
      candidate[hip!] &&
      candidate[other!] &&
      reference[hip!] &&
      reference[other!]
    ) {
      const c = mid(candidate[hip!]!, candidate[other!]!),
        r = dist(reference[hip!]!, reference[other!]!) / 2,
        d = dist(candidate[hip!]!, candidate[other!]!) / 2;
      if (d > 1e-5)
        for (const key of [hip!, other!])
          out[key] = [
            c[0] + ((candidate[key]![0] - c[0]) * r) / d,
            c[1] + ((candidate[key]![1] - c[1]) * r) / d,
          ];
    }
  for (const chain of chains)
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1]!,
        b = chain[i]!;
      if (
        !out[a] ||
        !candidate[a] ||
        !candidate[b] ||
        !reference[a] ||
        !reference[b]
      )
        continue;
      const d = dist(candidate[a]!, candidate[b]!);
      if (d > 1e-5) {
        const r = dist(reference[a]!, reference[b]!) / d;
        out[b] = [
          out[a]![0] + (candidate[b]![0] - candidate[a]![0]) * r,
          out[a]![1] + (candidate[b]![1] - candidate[a]![1]) * r,
        ];
      }
    }
  return out;
}
function correlation(a: number[], b: number[]) {
  const ma = mean(a),
    mb = mean(b);
  if (ma === null || mb === null || a.length < 3) return null;
  let top = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! - ma,
      y = b[i]! - mb;
    top += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa * bb < 1e-10 ? null : top / Math.sqrt(aa * bb);
}
function onset(frames: Array<{ time: number; points: Points }>) {
  const speeds: Array<{ time: number; speed: number }> = [];
  const scale = frames
    .map((f) => normalized(f.points)?.scale)
    .find((s) => s !== undefined);
  if (!scale) return null;
  // Use one fixed torso scale and retain root translation for onset. Re-centering
  // each frame would incorrectly call a lateral step stationary.
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!.points,
      b = frames[i]!.points,
      dt = frames[i]!.time - frames[i - 1]!.time;
    if (dt <= 0 || dt > 0.1) continue;
    const values = essential
      .filter((k) => a[k] && b[k])
      .map((k) => dist(a[k]!, b[k]!) / scale / dt);
    if (values.length >= 8)
      speeds.push({
        time: frames[i]!.time,
        speed: Math.sqrt(
          values.reduce((sum, n) => sum + n * n, 0) / values.length,
        ),
      });
  }
  for (let i = 0; i < speeds.length - 2; i++)
    if (
      speeds.slice(i, i + 3).every((v) => v.speed > 0.35) &&
      speeds[i + 2]!.time - speeds[i]!.time < 0.15
    )
      return speeds[i]!.time;
  return null;
}
export function detectionSummary(frames: PoseFrame[], threshold = 0.5) {
  const perJoint = Object.fromEntries(
    essential.map((k) => [
      k,
      { missingFrames: [] as number[], meanConfidence: 0, minConfidence: 1 },
    ]),
  );
  let detected = 0,
    complete = 0;
  for (const frame of frames) {
    if (frame.landmarks.length) detected++;
    let valid = true;
    for (const k of essential) {
      const p = frame.landmarks[poseIndices[k]!],
        confidence = p ? Math.min(p.visibility, p.presence) : 0;
      perJoint[k]!.meanConfidence += confidence;
      perJoint[k]!.minConfidence = Math.min(
        perJoint[k]!.minConfidence,
        confidence,
      );
      if (confidence < threshold) {
        valid = false;
        perJoint[k]!.missingFrames.push(frame.frame);
      }
    }
    if (valid) complete++;
  }
  for (const value of Object.values(perJoint))
    value.meanConfidence /= Math.max(1, frames.length);
  return {
    frames: frames.length,
    threshold,
    detectedFrames: detected,
    detectionRate: frames.length ? detected / frames.length : 0,
    essentialCompleteFrames: complete,
    essentialCompleteRate: frames.length ? complete / frames.length : 0,
    perJoint,
  };
}
export function evaluateMotion(
  reference: SkeletonFrame[],
  candidate: PoseFrame[],
  aspect: number,
  threshold = 0.5,
) {
  const aligned: Array<{
    time: number;
    r: NonNullable<ReturnType<typeof normalized>>;
    c: NonNullable<ReturnType<typeof normalized>>;
    truth: SkeletonFrame;
    raw: Points;
  }> = [];
  const rawErrors: number[] = [],
    adjustedErrors: number[] = [],
    angleErrors: number[] = [],
    weights: number[] = [];
  let unmatchedTimestamps = 0;
  for (const frame of candidate) {
    const truth = interpolateTruth(reference, frame.time);
    if (!truth) {
      unmatchedTimestamps++;
      continue;
    }
    const raw = posePoints(frame, aspect, threshold),
      r = normalized(referencePoints(truth, aspect)),
      c = normalized(raw);
    if (!r || !c) continue;
    aligned.push({ time: frame.time, r, c, truth, raw });
    const adjusted = proportionAdjusted(c.points, r.points);
    for (const k of essential) {
      if (!c.points[k] || !r.points[k]) continue;
      const point = frame.landmarks[poseIndices[k]!]!;
      weights.push(Math.min(point.visibility, point.presence));
      rawErrors.push(dist(r.points[k]!, c.points[k]!));
      adjustedErrors.push(dist(r.points[k]!, adjusted[k]!));
    }
    for (const [a, b, cKey] of chains) {
      if (
        !r.points[a!] ||
        !r.points[b!] ||
        !r.points[cKey!] ||
        !c.points[a!] ||
        !c.points[b!] ||
        !c.points[cKey!]
      )
        continue;
      const aa = angle(r.points[a!]!, r.points[b!]!, r.points[cKey!]!),
        bb = angle(c.points[a!]!, c.points[b!]!, c.points[cKey!]!);
      if (aa !== null && bb !== null) angleErrors.push(Math.abs(aa - bb));
    }
  }
  const weighted = (values: number[]) =>
    values.length
      ? values.reduce((sum, n, i) => sum + n * weights[i]!, 0) /
        weights.reduce((sum, n) => sum + n, 0)
      : null;
  const referenceOnset = onset(
      reference.map((f) => ({
        time: f.time,
        points: referencePoints(f, aspect),
      })),
    ),
    candidateOnset = onset(
      candidate.map((f) => ({
        time: f.time,
        points: posePoints(f, aspect, threshold),
      })),
    );
  const lagScores: Array<{
    lagSeconds: number;
    error: number | null;
    comparedFrames: number;
  }> = [];
  const step =
    reference.length > 1 ? reference[1]!.time - reference[0]!.time : 1 / 30;
  for (let lag = -1; lag <= 1 + step / 2; lag += step) {
    const errors: number[] = [];
    let count = 0;
    for (const sample of aligned) {
      const truth = interpolateTruth(reference, sample.time - lag),
        r = truth ? normalized(referencePoints(truth, aspect)) : null;
      if (!r) continue;
      let valid = 0;
      const adjusted = proportionAdjusted(sample.c.points, r.points);
      for (const k of essential)
        if (adjusted[k] && r.points[k]) {
          errors.push(dist(adjusted[k]!, r.points[k]!));
          valid++;
        }
      if (valid >= 8) count++;
    }
    lagScores.push({
      lagSeconds: Number(lag.toFixed(6)),
      error: mean(errors),
      comparedFrames: count,
    });
  }
  const best =
    lagScores
      .filter(
        (s) =>
          s.error !== null &&
          s.comparedFrames >= Math.max(10, aligned.length * 0.6),
      )
      .sort((a, b) => a.error! - b.error!)[0] || null;
  const first = aligned[0],
    lateralR: number[] = [],
    lateralC: number[] = [];
  if (first)
    for (const row of aligned) {
      lateralR.push((row.r.root[0] - first.r.root[0]) / first.r.scale);
      lateralC.push((row.c.root[0] - first.c.root[0]) / first.c.scale);
    }
  const amplitude = (a: number[]) =>
    a.length ? Math.max(...a) - Math.min(...a) : 0;
  const contact: Record<string, unknown> = {};
  for (const side of ["left", "right"]) {
    const key = `${side}Ankle`,
      index = poseIndices[key]!;
    const low = percentile(
      reference.map((f) => f.joints[key]!.world[1]),
      0.02,
    )!;
    const valid = candidate.filter(
      (f) =>
        f.landmarks[index] &&
        Math.min(
          f.landmarks[index]!.visibility,
          f.landmarks[index]!.presence,
        ) >= threshold,
    );
    const screenFloor = percentile(
      valid.map((f) => f.landmarks[index]!.y),
      0.98,
    );
    const sliding: number[] = [],
      referenceSliding: number[] = [];
    let agrees = 0,
      compared = 0,
      groundFrames = 0;
    for (let i = 1; i < aligned.length; i++) {
      const a = aligned[i - 1]!,
        b = aligned[i]!,
        dt = b.time - a.time;
      if (
        dt <= 0 ||
        dt > 0.1 ||
        !a.raw[key] ||
        !b.raw[key] ||
        screenFloor === null
      )
        continue;
      const ay = a.truth.joints[key]!.world,
        by = b.truth.joints[key]!.world;
      const explicit = b.truth.footContacts;
      const rContact = explicit
        ? explicit[side as "left" | "right"]
        : by[1] <= low + 0.025 && Math.abs(by[1] - ay[1]) / dt < 0.25;
      const previousContact =
        a.truth.footContacts?.[side as "left" | "right"] ??
        ay[1] <= low + 0.025;
      const cContact =
        b.raw[key]![1] >= screenFloor - 0.03 * b.c.scale &&
        Math.abs(b.raw[key]![1] - a.raw[key]![1]) / dt / b.c.scale < 0.3;
      if (rContact) {
        groundFrames++;
        if (previousContact)
          referenceSliding.push(Math.hypot(by[0] - ay[0], by[2] - ay[2]) / dt);
      }
      if (cContact)
        sliding.push(
          Math.abs(b.raw[key]![0] - a.raw[key]![0]) / dt / b.c.scale,
        );
      if (rContact === cContact) agrees++;
      compared++;
    }
    contact[side] = {
      referenceContactSource:
        reference[0]?.footContacts?.source ||
        "Inferred from ankle height and vertical velocity; approximate",
      referenceContactFrames: groundFrames,
      comparedFrames: compared,
      contactAgreement: compared ? agrees / compared : null,
      referenceStanceSpeedMetersPerSecond: mean(referenceSliding),
      estimatedImageStanceLateralSpeedTorsoLengthsPerSecond: mean(sliding),
      warning:
        "Image-only contact/sliding estimate; fixed camera assumed. No metric depth or force measurement.",
    };
  }
  return {
    method: {
      coordinates:
        "aspect-correct normalized 2D; pelvis centered; torso-length scale; per-limb lengths adjusted for proportions",
      confidenceThreshold: threshold,
      lagConvention:
        "Positive lag means candidate is delayed; search ±1 second. Periodic motion can have ambiguous phase.",
      onsetThresholdTorsoLengthsPerSecond: 0.35,
      unmatchedTimestamps,
      alignedFrames: aligned.length,
    },
    normalizedJointPositionError: {
      torsoNormalizedWeightedMean: weighted(rawErrors),
      proportionAdjustedWeightedMean: weighted(adjustedErrors),
      proportionAdjustedP95: percentile(adjustedErrors, 0.95),
      comparedJoints: rawErrors.length,
    },
    jointAngleDeviation2DDegrees: {
      mean: mean(angleErrors),
      p95: percentile(angleErrors, 0.95),
      samples: angleErrors.length,
    },
    motionOnset: {
      referenceSeconds: referenceOnset,
      candidateSeconds: candidateOnset,
      delaySeconds:
        referenceOnset !== null && candidateOnset !== null
          ? candidateOnset - referenceOnset
          : null,
    },
    temporalSynchronization: {
      bestLag: best,
      zeroLagError: lagScores.reduce((a, b) =>
        Math.abs(a.lagSeconds) < Math.abs(b.lagSeconds) ? a : b,
      ).error,
      lagScores,
    },
    lateralMovement: {
      rmseTorsoLengths: lateralR.length
        ? Math.sqrt(
            lateralR.reduce((s, n, i) => s + (n - lateralC[i]!) ** 2, 0) /
              lateralR.length,
          )
        : null,
      referenceAmplitudeTorsoLengths: amplitude(lateralR),
      candidateAmplitudeTorsoLengths: amplitude(lateralC),
      amplitudeRatio:
        amplitude(lateralR) > 0.03
          ? amplitude(lateralC) / amplitude(lateralR)
          : null,
      correlation: correlation(lateralR, lateralC),
    },
    footContactAndSliding: contact,
    detection: detectionSummary(candidate, threshold),
  };
}
export function skeletalPreflight(frames: SkeletonFrame[]) {
  if (frames.length < 2)
    throw new Error("Skeletal preflight requires at least two samples");
  const lengths: Record<string, number[]> = {},
    speeds: number[] = [],
    angles: Record<string, number[]> = {};
  let outOfFrame = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    if (
      Object.values(f.joints).some(
        (p) =>
          p.image[0] < 0 ||
          p.image[0] > 1 ||
          p.image[1] < 0 ||
          p.image[1] > 1 ||
          p.image[2] < -1 ||
          p.image[2] > 1,
      )
    )
      outOfFrame++;
    for (const chain of chains) {
      for (let n = 1; n < 3; n++) {
        const a = f.joints[chain[n - 1]!]!.world,
          b = f.joints[chain[n]!]!.world,
          key = `${chain[n - 1]}-${chain[n]}`;
        (lengths[key] ??= []).push(Math.hypot(...a.map((v, k) => v - b[k]!)));
      }
      const a = f.joints[chain[0]!]!.world,
        b = f.joints[chain[1]!]!.world,
        c = f.joints[chain[2]!]!.world;
      const ab = a.map((v, k) => v - b[k]!),
        cb = c.map((v, k) => v - b[k]!),
        cos =
          ab.reduce((s, v, k) => s + v * cb[k]!, 0) /
          (Math.hypot(...ab) * Math.hypot(...cb));
      (angles[chain[1]!] ??= []).push(
        (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI,
      );
    }
    if (i > 0) {
      const prev = frames[i - 1]!,
        dt = f.time - prev.time;
      for (const k of essential) {
        const a = f.joints[k]!.world,
          b = prev.joints[k]!.world;
        speeds.push(Math.hypot(...a.map((v, n) => v - b[n]!)) / dt);
      }
    }
  }
  const limbRelativeRange = Object.fromEntries(
    Object.entries(lengths).map(([k, a]) => [
      k,
      (Math.max(...a) - Math.min(...a)) / mean(a)!,
    ]),
  );
  return {
    frames: frames.length,
    outOfFrameFrames: outOfFrame,
    minimumMeshY: Math.min(...frames.map((f) => f.floorMin)),
    occupancy: {
      min: Math.min(...frames.map((f) => f.occupancy)),
      max: Math.max(...frames.map((f) => f.occupancy)),
      target:
        "Combined motion-envelope framing approximately 80–85%; shared fixed camera",
    },
    limbRelativeRange,
    jointInteriorAnglesDegrees: Object.fromEntries(
      Object.entries(angles).map(([k, a]) => [
        k,
        { min: Math.min(...a), max: Math.max(...a) },
      ]),
    ),
    maxJointSpeedMetersPerSecond: Math.max(...speeds),
    limits: {
      minimumMeshY: -0.025,
      maxLimbRelativeRange: 0.02,
      maxJointSpeedMetersPerSecond: 12,
      minimumInteriorKneeDegrees: 15,
    },
    passed:
      outOfFrame === 0 &&
      Math.min(...frames.map((f) => f.floorMin)) >= -0.025 &&
      Object.values(limbRelativeRange).every((n) => n < 0.02) &&
      Math.max(...speeds) < 12 &&
      ["leftKnee", "rightKnee"].every((k) => Math.min(...angles[k]!) >= 15),
  };
}
