import path from "node:path";
import {
  readFile,
  readdir,
  writeFile,
  copyFile,
  mkdir,
} from "node:fs/promises";
import {
  verifyControlledPlan,
  controlledIds,
} from "../src/experiments/controlledPlan.server";
import { poseIndices, type PoseFrame } from "../src/evaluation/types";
import { probe, hash } from "./lib/media";

const directory = process.argv[2];
if (!directory) throw new Error("Provide experiment directory");
const dir = path.resolve(directory),
  { plan, sha256 } = await verifyControlledPlan(dir),
  review = path.join(dir, "review");
if (
  sha256 !== "24014ce1e987b5551feac09fab85c9d23f8771cc56f75dfa774a384e07b02652"
)
  throw new Error(
    "Recorded visual judgments apply only to this sealed experiment; review new takes separately",
  );
await mkdir(review, { recursive: true });
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}
const index = await json<Record<string, { folder: string; video: string }>>(
  path.join(dir, "analysis-index.json"),
);
const quantitative = await json<{
  tests: Record<
    string,
    {
      assessment: { numericOutcome: string };
      metrics: {
        evaluation: {
          normalizedJointPositionError: {
            torsoNormalizedWeightedMean: number;
            proportionAdjustedWeightedMean: number;
          };
          jointAngleDeviation2DDegrees: { mean: number };
          motionOnset: { delaySeconds: number };
          temporalSynchronization: { bestLag: { lagSeconds: number } };
          lateralMovement: {
            correlation: number;
            amplitudeRatio: number;
            rmseTorsoLengths: number;
          };
        };
      };
    }
  >;
}>(path.join(review, "quantitative-summary.json"));
const bounds: Record<string, unknown> = {};
const handNames = {
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
};
for (const id of [...controlledIds, "ordinary-i2v-baseline"]) {
  const { frames } = await json<{ frames: PoseFrame[] }>(
    path.join(dir, index[id]!.folder, "landmarks.json"),
  );
  const perJoint = Object.fromEntries(
    Object.entries({ ...poseIndices, ...handNames }).map(([name, i]) => {
      const out = frames.filter((f) => {
        const p = f.landmarks[i];
        return p && (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1);
      });
      return [
        name,
        {
          outsideImageFrames: out.length,
          frameIndices: out.map((f) => f.frame),
          times: out.map((f) => f.time),
        },
      ];
    }),
  );
  const handFrames = frames.filter((f) =>
    Object.values(handNames).some((i) => {
      const p = f.landmarks[i];
      return p && (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1);
    }),
  );
  bounds[id] = {
    perJoint,
    anyHandOutsideFrames: handFrames.length,
    anyHandOutsideFrameIndices: handFrames.map((f) => f.frame),
    interpretation:
      "Post-plan diagnostic, not a change to the sealed confidence gate. Predicted coordinates outside the image flag unreliable framing even if confidence is high. Counts are predictions, not pixel-exact segmentation.",
  };
}
await writeFile(
  path.join(review, "image-bound-diagnostic.json"),
  JSON.stringify(bounds, null, 2) + "\n",
);

const method =
  "Assistant visual inspection of 20 RGB samples at 4 FPS per take, synchronized reference/generated contact sheets, historical-baseline comparison and selected full-resolution decoded frames/overlays. Provisional; human playback acceptance remains pending.";
const visual = {
  "native-jumping-jacks": {
    scores: {
      photorealism: 4,
      identity: 3,
      anatomy: 4,
      backgroundStability: 4,
      cameraStability: 5,
    },
    usableSeconds: 4,
    usableSecondsStatus: "Provisional estimate, not approved edit points",
    majorArtifacts: [
      "Overhead hands leave the image; visible hand/finger clipping at repeated arm raises",
    ],
    observations: [
      "Motion cadence/arm-leg pattern transfers and visible limb continuity is plausible",
      "Fast jumping introduces facial softness and intermittent hair/face obscuration, reducing confidence in identity preservation",
      "15/150 frames contain predicted hand landmarks outside the image, despite every essential landmark exceeding the 0.5 confidence threshold",
      "Neutral background and vertical tonal seams from the input are retained; they are not the Mixamo studio",
      "Hands cannot be fully assessed while outside the frame",
    ],
    reviewMethod: method,
    humanPlaybackApproved: false,
    provisionalVisualOutcome:
      "fail: identity score below 4 and major framing artifact",
  },
  "procedural-step-touch": {
    scores: {
      photorealism: 4,
      identity: 4,
      anatomy: 4,
      backgroundStability: 5,
      cameraStability: 5,
    },
    usableSeconds: 4.5,
    usableSecondsStatus: "Provisional estimate, not approved edit points",
    majorArtifacts: [],
    observations: [
      "Fictional instructor identity, burgundy outfit, leg warmers and white shoes remain consistent in the inspected samples",
      "Authored alternating foot travel and root weight shifts are visible; this is substantially closer to reference than the historical in-place I2V motion",
      "Full body remains visible; no predicted hand landmarks outside the image",
      "Hands have limited fine detail and foot contact is approximate, not physically exact; these remain review items",
      "Neutral background, lighting and camera remain stable in the sampled frames; no extra people or cuts observed",
    ],
    reviewMethod: method,
    humanPlaybackApproved: false,
    provisionalVisualOutcome: "pass, awaiting human playback review",
  },
};
await writeFile(
  path.join(review, "visual-scorecard.json"),
  JSON.stringify(visual, null, 2) + "\n",
);

const httpFiles = (await readdir(path.join(dir, "jobs/http"))).filter((f) =>
  f.endsWith(".json"),
);
const observations = await Promise.all(
  httpFiles.map(async (file) => ({
    file,
    ...(await json<{
      scope: string;
      request: { method: string; url: string };
      response: { headers: Record<string, string> };
    }>(path.join(dir, "jobs/http", file))),
  })),
);
const submissions = observations.filter(
  (o) => o.scope.startsWith("submit-") && o.request.method === "POST",
);
if (submissions.length !== 2)
  throw new Error(`Unexpected generation POST count: ${submissions.length}`);
const billing = controlledIds.map((id) => {
  const evidence = observations.find(
    (o) =>
      o.scope === `collect-${id}` &&
      o.response.headers["x-fal-billable-units"] !== undefined,
  );
  const units = evidence
    ? Number(evidence.response.headers["x-fal-billable-units"])
    : null;
  return {
    id,
    reportedBillableUnits: units,
    rateUsdPerSecond: plan.pricing.usdPerOutputSecond,
    derivedUsd: units !== null ? units * plan.pricing.usdPerOutputSecond : null,
    evidence: evidence ? `jobs/http/${evidence.file}` : null,
    actualInvoiceUsd: null,
  };
});
const jobs = await Promise.all(
  controlledIds.map((id) =>
    json<{
      requestId: string;
      raw: { file: string; sha256: string; media: ReturnType<typeof probe> };
    }>(path.join(dir, "jobs", `${id}.json`)),
  ),
);
for (const job of jobs)
  if ((await hash(path.join(dir, job.raw.file))) !== job.raw.sha256)
    throw new Error("Raw output changed");
const baselineMetrics = await json<{
  evaluation: (typeof quantitative.tests)[string]["metrics"]["evaluation"];
  coverage: { essentialCompleteRate: number };
}>(path.join(dir, index["ordinary-i2v-baseline"]!.folder, "metrics.json"));
const native = quantitative.tests["native-jumping-jacks"]!.metrics.evaluation,
  procedural = quantitative.tests["procedural-step-touch"]!.metrics.evaluation,
  baseline = baselineMetrics.evaluation;
const improvement =
  1 -
  procedural.normalizedJointPositionError.proportionAdjustedWeightedMean /
    baseline.normalizedJointPositionError.proportionAdjustedWeightedMean;
const totalDerived = billing.every((b) => b.derivedUsd !== null)
  ? billing.reduce((sum, b) => sum + b.derivedUsd!, 0)
  : null;
const result = {
  planSha256: sha256,
  status:
    "single-actor procedural feasibility supported; visual playback acceptance pending; reliability not established",
  numericalOutcomes: Object.fromEntries(
    controlledIds.map((id) => [
      id,
      quantitative.tests[id]!.assessment.numericOutcome,
    ]),
  ),
  visualReview: visual,
  boundsDiagnostic: bounds,
  submissions: submissions.map((s) => ({
    scope: s.scope,
    evidence: `jobs/http/${s.file}`,
  })),
  generationCount: 2,
  automaticRetries: 0,
  endpointFallbacks: 0,
  approvedMaximumUsd: 1,
  billing,
  providerUnitsTimesApprovedRateUsd: totalDerived,
  actualInvoiceUsd: null,
  baselineComparison: {
    adjustedJointErrorReduction: improvement,
    conditions: plan.conditions.baseline,
    notMatchedControl: true,
  },
  nextStep:
    "Human playback review, then a separately approved single-actor reproducibility check. Native test additionally needs target-image headroom/framing correction. No multi-actor expansion or further paid requests authorized.",
};
await writeFile(
  path.join(review, "experiment-result.json"),
  JSON.stringify(result, null, 2) + "\n",
);
const format = (n: number, d = 4) =>
  Number.isFinite(n) ? n.toFixed(d) : "unknown";
const row = (name: string, e: typeof native) =>
  `| ${name} | ${format(e.normalizedJointPositionError.torsoNormalizedWeightedMean)} | ${format(e.normalizedJointPositionError.proportionAdjustedWeightedMean)} | ${format(e.jointAngleDeviation2DDegrees.mean, 2)} | ${format(e.motionOnset.delaySeconds, 3)} | ${format(e.temporalSynchronization.bestLag.lagSeconds, 3)} | ${format(e.lateralMovement.correlation, 3)} | ${format(e.lateralMovement.amplitudeRatio, 3)} |`;
const report = `# Controlled neural motion-transfer experiment — 6 December 2026

**Result: programmatically authored single-actor motion transfer is feasible in this take.** Procedural step-touch passes every preregistered numerical criterion and provisional visual review. Native Jumping Jacks passes numerically but has cropped overhead hands and weaker identity clarity. Human playback acceptance is pending. One take per reference does not establish repeatability or authorize M3.

## Protocol and integrity

Sealed plan: \`${sha256}\`. The user approved a $1 total maximum, two five-second jobs, one per reference, zero retries and no fallback endpoints. Both used \`${plan.endpoint}\`, the identical approved burgundy instructor crop, identical prompt, video orientation, original sound off and safety checking on. Native uses the common stationary camera; procedural uses its separately approved tighter stationary camera. Their source motion/cadence/framing differ, so this is not a pure one-variable authorship ablation.

Both outputs are 1280×720, 30 FPS, 150 frames, exactly 5.000 seconds, H.264/yuv420p. Raw bytes, SHA-256, exact wire inputs, upload bindings, request IDs, queue/status/result responses, HTTP response metadata and download metadata are preserved. Two generation POSTs were observed; no retries or fallback submissions occurred.

- Native request: \`${jobs[0]!.requestId}\`
- Procedural request: \`${jobs[1]!.requestId}\`
- Each result response reported **5 billable units**. At the approved $0.07/s rate, this implies **$0.35 each / $0.70 total**, below the $1 cap. This is derived from provider units and the approved price, not independently reconciled invoice data. See experiment-result.json for the HTTP evidence; actual invoice fields remain null.

## Motion measurements

Every output frame was analyzed using the pinned local pose model and unchanged evaluation pipeline. Actual presentation timestamps were interpolated against the corresponding scene skeleton. Primary metrics and comparison videos are **not shifted** to hide delay. A negative lag means the generated motion best matches a slightly later reference pose; it is a phase estimate, not proof of causal latency.

| Take | Torso-normalized joint error | Proportion-adjusted joint error | Mean 2D angle error (°) | Kinematic onset delay (s) | Best phase lag (s) | Lateral correlation | Lateral amplitude ratio |
| --- | --- | --- | --- | --- | --- | --- | --- |
${row("Native motion control", native)}
${row("Procedural motion control", procedural)}
${row("Historical ordinary I2V", baseline)}

Joint errors are mean Euclidean 2D errors in torso-length units, not meters. Raw torso-normalized errors are retained because proportion adjustment removes body-shape differences and can hide absolute image-space discrepancies. Angles cover projected elbows/knees, not reconstructed physical 3D joints. Root lateral motion is evaluated separately. Native pelvis travel is too small for a meaningful lateral amplitude-ratio acceptance gate; its reported ratio is descriptive only.

Both generated clips and the historical baseline returned a detected person and complete essential landmark sets in **100%** of their frames at min(visibility,presence) >=0.5. This did not guarantee visible hands: a separate post-plan coordinate-bound diagnostic flags hand landmarks outside the image in **15/150 native frames**, versus **0/150 procedural frames**. Full-resolution RGB samples confirm native overhead hand cropping. The sealed confidence metric and criteria were not changed after seeing this issue.

Procedural lateral RMSE is **${format(procedural.lateralMovement.rmseTorsoLengths)} torso lengths**, correlation **${format(procedural.lateralMovement.correlation, 3)}**, amplitude **${format(procedural.lateralMovement.amplitudeRatio * 100, 1)}%** of reference. Its best phase is about two 30-FPS frames early. Native's unshifted adjusted joint error is close to the 0.10 acceptance boundary; passing the mean does not erase its larger tail errors or cropping. Full distributions, lag curves, per-joint confidences and missing-frame lists are retained in each metrics.json/landmarks.json.

Foot contact remains approximate. Procedural contact agreement is about **72.5% left / 73.8% right**, versus **52.9% / 48.7%** for historical I2V. Estimated procedural stance lateral speed is **0.058 / 0.110 torso lengths per second**. Ground-truth support-foot speed is effectively zero; detector noise, phase offset, shoe/proportion differences and contact heuristics affect these estimates. Native inferred contact is distinguished from authored procedural contacts. These were preregistered diagnostics, not hard physical-contact gates.

## Separate visual review

These are provisional assistant judgments from 20 RGB samples at 4 FPS per take, synchronized contact sheets, and selected full-resolution frames/overlays. They are separate from pose scores and do not replace user playback review.

| Take | Photorealism | Identity | Anatomy | Background stability | Camera stability | Usable seconds estimate | Visual outcome |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Native | 4 | 3 | 4 | 4 | 5 | 4.0 | Fail: identity clarity and cropped overhead hands |
| Procedural | 4 | 4 | 4 | 5 | 5 | 4.5 | Provisional pass; playback acceptance pending |

Native transfers the recognizable jumping-jack pattern and cadence, but repeated arm raises exceed the framing and fast motion softens/obscures the face. The missing hands cannot be fully graded. Procedural retains the fictional instructor, outfit, visible body/feet, stationary camera and neutral backdrop, with the authored alternating lateral travel plainly visible. Fine hand detail and foot contact remain review items. The neutral image's vertical tonal boundaries remain; preserving the Mixamo studio was not an input expectation.

## Historical baseline and interpretation

The procedural adjusted joint error is about **${format(improvement * 100, 1)}% lower** than historical I2V, and mean angle error falls from **${format(baseline.jointAngleDeviation2DDegrees.mean, 2)}° to ${format(procedural.jointAngleDeviation2DDegrees.mean, 2)}°**. Lateral correlation changes from **${format(baseline.lateralMovement.correlation, 3)} to ${format(procedural.lateralMovement.correlation, 3)}**; historical travel amplitude is about **${format(baseline.lateralMovement.amplitudeRatio * 100, 1)}%** of the target.

This is a retrospective comparator, not a new matched I2V control. The preserved baseline used Kling 2.6 **Pro image-to-video**, the same identity crop but a **different, step-touch-specific prompt**, no motion-video conditioning and the earlier mannequin experiment. It is 1920×1080 at 24 FPS, 121 frames / 5.041667 seconds. Both baseline and current procedural output were evaluated here against the **same tighter procedural skeleton** with timestamp interpolation, framing/proportion normalization and no primary phase shift. Endpoint/tier, prompt, source framing/body proportions and conditioning differences prevent assigning all improvement to one isolated variable. The two samples also cannot establish statistical reliability.

## Artifacts and reproduction

- Original raw outputs: ../takes/native-jumping-jacks/raw.mp4 and ../takes/procedural-step-touch/raw.mp4.
- Native/procedural reference-vs-generated.mp4: reference LEFT, generated RIGHT.
- Native/procedural reference-generated-overlay.mp4: reference LEFT, generated CENTER, overlay RIGHT (green detection/cyan projected truth).
- procedural-reference-i2v-motion-control.mp4: reference LEFT, historical I2V CENTER, current motion control RIGHT.
- Each comparison has a synchronized contact sheet. Each analysis folder contains a skeleton-overlay video, complete landmark export, detector confidence and motion metrics.
- quantitative-summary.json, visual-scorecard.json, image-bound-diagnostic.json and experiment-result.json preserve separate numerical, visual, framing and spending evidence.

Safe local regeneration of derived review artifacts: \`node --import tsx scripts/evaluate-controlled-motion.ts EXPERIMENT_DIRECTORY\`. Existing raw takes and sealed inputs are not changed. Collect only existing jobs with \`node --import tsx scripts/run-controlled-motion.ts collect EXPERIMENT_DIRECTORY --env-file PATH\`; it never submits generation. Do not rerun submit. The plan and evaluator fingerprints verify unchanged after collection and analysis.

**Next step:** human playback review, then a separately approved single-character reproducibility test. Native conditioning additionally needs target-image headroom/framing correction. No extra generation, multiple actors, compositing or architecture expansion was performed or authorized.
`;
await writeFile(path.join(review, "DETAILED_REPORT.md"), report);
const concise = `# Controlled neural motion-transfer experiment — 6 December 2026

**Procedural transfer is feasible in this take.** It passes every preregistered numeric target and provisional visual review. Native Jumping Jacks passes numerically but fails visual acceptance because overhead hands are cropped and identity clarity degrades in fast motion. Human playback acceptance is pending; two one-shot samples do not establish reliability or authorize M3.

## Protocol and cost

One generation per validated reference, same burgundy instructor crop, same prompt and Kling 2.6 Standard Motion Control configuration; **two POSTs, zero retries/fallbacks**. Both raw outputs are 5.000 seconds, 1280×720, 30 FPS, 150 frames, H.264/yuv420p. Raw bytes, complete available provider responses/HTTP metadata and hashes are preserved. The approved $1 plan, input snapshots and evaluator remain unchanged; full SHA-256 is in [the sealed plan](../PLAN.md).

Provider responses report 5 billable units each. At the approved $0.07/s rate: **$0.35 each / $0.70 total**. Invoice billing was not independently reconciled; evidence is in [experiment-result.json](experiment-result.json).

## Motion results

Every frame was evaluated against corresponding ground truth using actual timestamps and the pinned detector. Comparisons are unshifted. Joint error is mean proportion-adjusted 2D error in torso lengths; raw errors and distributions remain available. Negative phase lag means the generated cycle best matches a slightly later reference pose.

| Take | Joint error | Mean angle error | Onset delay | Phase lag | Lateral correlation | Travel amplitude / reference |
| --- | --- | --- | --- | --- | --- | --- |
| Native motion control | 0.0989 | 6.23° | ~0 ms | -67 ms | 0.871* | 119.3%* |
| Procedural motion control | **0.0246** | **4.64°** | -33 ms | -67 ms | **0.981** | **112.9%** |
| Historical ordinary I2V | 0.1222 | 20.08° | +183 ms | -733 ms | -0.160 | 26.9% |

*Native root travel is too small for a meaningful amplitude-ratio gate. Procedural lateral RMSE is 0.0734 torso lengths. All three takes return confident essential landmarks in 100% of frames, but native hand predictions leave the image in 15/150 frames. High confidence does not imply actual visibility; RGB inspection confirms cropping. This added diagnostic did not alter sealed scores or thresholds.

Contact agreement (left/right) is 94.6/83.9% native, 72.5/73.8% procedural, and 52.9/48.7% baseline. These are uncertain image-based diagnostics, not force/contact measurements; native contacts are inferred, procedural reference contacts are authored. Procedural inferred stance speed is 0.058/0.110 torso lengths/s despite essentially zero reference stance drift.

## Separate visual review

| Take | Realism | Identity | Anatomy | Background | Camera | Usable seconds estimate |
| --- | --- | --- | --- | --- | --- | --- |
| Native | 4/5 | 3/5 | 4/5 | 4/5 | 5/5 | 4.0 |
| Procedural | 4/5 | 4/5 | 4/5 | 5/5 | 5/5 | 4.5 |

Provisional review used 20 RGB samples at 4 FPS per take, synchronized contact sheets and full-resolution frames/overlays. Native has a major framing artifact: cropped overhead hands. Procedural retains the character/outfit and full body with visible authored lateral motion; fine hands and foot contact remain review items. Neutral image-background seams remain; preservation of the Mixamo studio was not expected. See [visual scorecard](visual-scorecard.json).

## Historical baseline and review videos

Procedural adjusted joint error is **79.9% lower** than historical I2V. This is retrospective, not a matched new control: I2V used Kling 2.6 Pro, a different step-touch prompt, no video conditioning, and 24 FPS/5.041667 seconds; current motion control uses the validated tight procedural reference and shared neutral prompt. Both are evaluated against the same tight ground truth. Camera/cadence also differ between native and procedural conditions; do not attribute every difference to animation authorship alone.

- [Procedural reference vs generated](procedural-step-touch-reference-vs-generated.mp4): reference LEFT, generated RIGHT.
- [Native reference vs generated](native-jumping-jacks-reference-vs-generated.mp4).
- [Procedural reference / generated / skeleton overlay](procedural-step-touch-reference-generated-overlay.mp4).
- [Native reference / generated / skeleton overlay](native-jumping-jacks-reference-generated-overlay.mp4).
- [Reference / historical I2V / new motion control](procedural-reference-i2v-motion-control.mp4).

Each has a synchronized contact sheet; complete landmarks, metrics and skeleton-only diagnostic videos are in the analysis folders. [Detailed report](DETAILED_REPORT.md), [numeric summary](quantitative-summary.json) and [image-bound audit](image-bound-diagnostic.json) retain the full evidence and limitations.

**Next:** user playback review, then a separately approved single-actor reproducibility check. Native target-image headroom is a specific variable to correct/test. No additional generation or application expansion was performed.
`;
await writeFile(path.join(review, "REPORT.md"), concise);
console.log(`Final report: ${path.join(review, "REPORT.md")}`);
