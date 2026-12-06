import type { evaluateMotion } from "../evaluation/metrics";
import type { PoseFrame, SkeletonFrame } from "../evaluation/types";
import { interpolateTruth } from "../evaluation/metrics";
import { repeatabilityCriteria } from "./repeatabilityPlan.server";
export type Metrics = {
  coverage: { detectionRate: number; essentialCompleteRate: number };
  evaluation: ReturnType<typeof evaluateMotion>;
};
export function assessRepeat(metrics: Metrics) {
  const e = metrics.evaluation,
    c = repeatabilityCriteria;
  const checks: Array<{
    name: string;
    actual: number | null;
    passed: boolean | null;
    target: string;
  }> = [];
  const minimum = (name: string, actual: number | null, value: number) =>
    checks.push({
      name,
      actual,
      passed: actual === null ? null : actual >= value,
      target: `>=${value}`,
    });
  const maximum = (
    name: string,
    actual: number | null,
    value: number,
    absolute = false,
  ) =>
    checks.push({
      name,
      actual,
      passed:
        actual === null
          ? null
          : (absolute ? Math.abs(actual) : actual) <= value,
      target: `${absolute ? "absolute " : ""}<=${value}`,
    });
  minimum(
    "personDetectionRate",
    metrics.coverage.detectionRate,
    c.confidence.minimumPersonDetectionRate,
  );
  minimum(
    "completeEssentialRate",
    metrics.coverage.essentialCompleteRate,
    c.confidence.minimumCompleteEssentialRate,
  );
  maximum(
    "normalizedJointErrorTorsoLengths",
    e.normalizedJointPositionError.proportionAdjustedWeightedMean,
    c.primaryMotion.proportionAdjustedMeanJointErrorMaxTorsoLengths,
  );
  maximum(
    "mean2DJointAngleErrorDegrees",
    e.jointAngleDeviation2DDegrees.mean,
    c.primaryMotion.mean2DJointAngleErrorMaxDegrees,
  );
  maximum(
    "kinematicOnsetDelaySeconds",
    e.motionOnset.delaySeconds,
    c.primaryMotion.absoluteKinematicOnsetDelayMaxSeconds,
    true,
  );
  maximum(
    "bestPhaseLagSeconds",
    e.temporalSynchronization.bestLag?.lagSeconds ?? null,
    c.primaryMotion.absoluteBestPhaseLagMaxSeconds,
    true,
  );
  if (
    e.lateralMovement.referenceAmplitudeTorsoLengths >=
    c.lateral.appliesIfReferenceAmplitudeAtLeastTorsoLengths
  ) {
    minimum(
      "lateralCorrelation",
      e.lateralMovement.correlation,
      c.lateral.correlationMin,
    );
    minimum(
      "lateralAmplitudeRatioMinimum",
      e.lateralMovement.amplitudeRatio,
      c.lateral.amplitudeRatioMin,
    );
    maximum(
      "lateralAmplitudeRatioMaximum",
      e.lateralMovement.amplitudeRatio,
      c.lateral.amplitudeRatioMax,
    );
    maximum(
      "lateralRmseTorsoLengths",
      e.lateralMovement.rmseTorsoLengths,
      c.lateral.rmseMaxTorsoLengths,
    );
  }
  const minimumError = e.temporalSynchronization.bestLag?.error;
  const nearBest =
    minimumError === null || minimumError === undefined
      ? []
      : e.temporalSynchronization.lagScores.filter(
          (row, i, all) =>
            row.error !== null &&
            row.error <= minimumError * 1.05 &&
            row.error <= (all[i - 1]?.error ?? Infinity) &&
            row.error <= (all[i + 1]?.error ?? Infinity),
        );
  const phaseAmbiguityDiagnostic = nearBest.some((a) =>
    nearBest.some((b) => Math.abs(a.lagSeconds - b.lagSeconds) > 0.2),
  );
  return {
    numericOutcome: checks.some((c) => c.passed === false)
      ? "fail"
      : checks.some((c) => c.passed === null) || phaseAmbiguityDiagnostic
        ? "inconclusive"
        : "pass",
    checks,
    phaseAmbiguityDiagnostic,
    nearBestPhaseMinima: nearBest,
    phaseNote:
      "5%-near-best local minima are an ambiguity diagnostic, not a new acceptance threshold. Primary comparisons remain unshifted.",
    lateralGateApplied:
      e.lateralMovement.referenceAmplitudeTorsoLengths >=
      c.lateral.appliesIfReferenceAmplitudeAtLeastTorsoLengths,
  };
}

export function auditImageBounds(frames: PoseFrame[]) {
  const groups = {
    head: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    wrists: [15, 16],
    hands: [15, 16, 17, 18, 19, 20, 21, 22],
    ankles: [27, 28],
    feet: [27, 28, 29, 30, 31, 32],
  };
  const perLandmark = Array.from({ length: 33 }, (_, i) => {
    const missing: number[] = [],
      outside: number[] = [],
      unreliable: number[] = [];
    for (const f of frames) {
      const p = f.landmarks[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        missing.push(f.frame);
        continue;
      }
      const confidence = Math.min(p.visibility, p.presence);
      if (!Number.isFinite(confidence) || confidence < 0.5) {
        unreliable.push(f.frame);
        continue;
      }
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) outside.push(f.frame);
    }
    return {
      index: i,
      missingFrameIndices: missing,
      unreliableFrameIndices: unreliable,
      outsideFrameIndices: outside,
    };
  });
  const flagged = (
    indices: number[],
    key:
      "missingFrameIndices" | "unreliableFrameIndices" | "outsideFrameIndices",
  ) =>
    [...new Set(indices.flatMap((i) => perLandmark[i]![key]))].sort(
      (a, b) => a - b,
    );
  return {
    frames: frames.length,
    confidenceThreshold: 0.5,
    perLandmark,
    groups: Object.fromEntries(
      Object.entries(groups).map(([name, ids]) => [
        name,
        {
          missingFrameIndices: flagged(ids, "missingFrameIndices"),
          unreliableFrameIndices: flagged(ids, "unreliableFrameIndices"),
          outsideFrameIndices: flagged(ids, "outsideFrameIndices"),
        },
      ]),
    ),
    flaggedFrames: frames
      .filter((f) =>
        perLandmark.some((p) =>
          [
            ...p.missingFrameIndices,
            ...p.unreliableFrameIndices,
            ...p.outsideFrameIndices,
          ].includes(f.frame),
        ),
      )
      .map((f) => ({ frame: f.frame, time: f.time })),
    note: "Predicted coordinates only: inspect RGB at flagged timestamps. High confidence does not prove visibility; confirmed cropping fails separate visual acceptance.",
  };
}
export function repeatValues(m: Metrics) {
  const e = m.evaluation;
  return {
    rawJointError: e.normalizedJointPositionError.torsoNormalizedWeightedMean,
    adjustedJointError:
      e.normalizedJointPositionError.proportionAdjustedWeightedMean,
    angleDegrees: e.jointAngleDeviation2DDegrees.mean,
    onsetSeconds: e.motionOnset.delaySeconds,
    phaseLagSeconds: e.temporalSynchronization.bestLag?.lagSeconds ?? null,
    lateralCorrelation: e.lateralMovement.correlation,
    lateralAmplitudeRatio: e.lateralMovement.amplitudeRatio,
    lateralRmse: e.lateralMovement.rmseTorsoLengths,
    detectionRate: m.coverage.detectionRate,
    essentialRate: m.coverage.essentialCompleteRate,
  };
}
export function distribution(values: Array<number | null>) {
  const known = values
      .filter((x): x is number => x !== null && Number.isFinite(x))
      .sort((a, b) => a - b),
    n = known.length;
  return {
    available: n,
    scheduled: 3,
    missing: 3 - n,
    min: n ? known[0] : null,
    max: n ? known[n - 1] : null,
    median: n
      ? (known[Math.floor((n - 1) / 2)]! + known[Math.floor(n / 2)]!) / 2
      : null,
  };
}

export function lateralScaleDiagnostic(
  candidate: PoseFrame[],
  truth: SkeletonFrame[],
  aspect: number,
) {
  const rows: Array<{
    candidateRoot: number;
    referenceRoot: number;
    candidateTorso: number;
    referenceTorso: number;
  }> = [];
  function body(points: number[][]) {
    const root = [
        (points[0]![0]! + points[1]![0]!) / 2,
        (points[0]![1]! + points[1]![1]!) / 2,
      ],
      shoulder = [
        (points[2]![0]! + points[3]![0]!) / 2,
        (points[2]![1]! + points[3]![1]!) / 2,
      ];
    return {
      root: root[0]!,
      torso: Math.hypot(
        (root[0]! - shoulder[0]!) * aspect,
        root[1]! - shoulder[1]!,
      ),
    };
  }
  for (const frame of candidate) {
    const r = interpolateTruth(truth, frame.time),
      indices = [23, 24, 11, 12];
    if (
      !r ||
      indices.some(
        (i) =>
          !frame.landmarks[i] ||
          !Number.isFinite(
            Math.min(
              frame.landmarks[i]!.presence,
              frame.landmarks[i]!.visibility,
            ),
          ) ||
          Math.min(
            frame.landmarks[i]!.presence,
            frame.landmarks[i]!.visibility,
          ) < 0.5,
      )
    )
      continue;
    const c = body(
        indices.map((i) => [frame.landmarks[i]!.x, frame.landmarks[i]!.y]),
      ),
      ref = body(
        ["leftHip", "rightHip", "leftShoulder", "rightShoulder"].map(
          (k) => r.joints[k]!.image,
        ),
      );
    if (c.torso > 1e-5 && ref.torso > 1e-5)
      rows.push({
        candidateRoot: c.root,
        referenceRoot: ref.root,
        candidateTorso: c.torso,
        referenceTorso: ref.torso,
      });
  }
  if (!rows.length) return null;
  const median = (v: number[]) => {
      const s = v.slice().sort((a, b) => a - b);
      return (
        (s[Math.floor((s.length - 1) / 2)]! + s[Math.floor(s.length / 2)]!) / 2
      );
    },
    amplitude = (v: number[]) => Math.max(...v) - Math.min(...v);
  const referenceAmplitude = amplitude(rows.map((r) => r.referenceRoot));
  if (referenceAmplitude < 1e-5) return null;
  const screenTravelRatio =
      amplitude(rows.map((r) => r.candidateRoot)) / referenceAmplitude,
    first = rows[0]!;
  return {
    comparedFrames: rows.length,
    screenTravelRatio,
    firstTorsoCandidate: first.candidateTorso,
    firstTorsoReference: first.referenceTorso,
    medianTorsoCandidate: median(rows.map((r) => r.candidateTorso)),
    medianTorsoReference: median(rows.map((r) => r.referenceTorso)),
    originalFirstTorsoRatio:
      (screenTravelRatio * first.referenceTorso) / first.candidateTorso,
    posthocMedianTorsoRatio:
      (screenTravelRatio * median(rows.map((r) => r.referenceTorso))) /
      median(rows.map((r) => r.candidateTorso)),
    note: "Post-hoc sensitivity diagnostic only, never a replacement acceptance score. Screen travel is affected by framing/body size; median torso normalization is an alternative, not a calibrated physical measurement.",
  };
}
