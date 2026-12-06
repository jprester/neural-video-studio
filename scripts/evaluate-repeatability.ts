import path from "node:path";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  access,
  copyFile,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import {
  verifyRepeatabilityPlan,
  repeatIds,
} from "../src/experiments/repeatabilityPlan.server";
import {
  controlledAssetPath,
  digest,
} from "../src/experiments/controlledPlan.server";
import {
  assessRepeat,
  auditImageBounds,
  repeatValues,
  distribution,
  lateralScaleDiagnostic,
  type Metrics,
} from "../src/experiments/repeatabilityReview.server";
import type { PoseFrame, SkeletonFrame } from "../src/evaluation/types";
import { hash, probe, ffmpeg } from "./lib/media";

if (!process.argv[2]) throw new Error("Provide repeatability directory");
const dir = path.resolve(process.argv[2]),
  { plan, sha256 } = await verifyRepeatabilityPlan(dir),
  review = path.join(dir, "review");
await mkdir(review, { recursive: true });
const asset = (key: string) => controlledAssetPath(dir, plan.assets[key]!);
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function save(file: string, value: unknown) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}
interface Analysis {
  folder: string;
  video: string;
  videoSha256: string;
  planSha256: string;
  modelSha256: string;
}
const indexFile = path.join(dir, "analysis-index.json"),
  index: Record<string, Analysis> = (await exists(indexFile))
    ? await json(indexFile)
    : {};
const ids = ["procedural-original-1", ...repeatIds];
const truth = await json<{ frames: SkeletonFrame[] }>(
  asset("procedural-truth"),
);
const takes: Record<
  string,
  {
    status: string;
    video?: string;
    metrics?: Metrics;
    frames?: PoseFrame[];
    overlay?: string;
    requestId?: string;
  }
> = {};
const origLandmarks = await json<{
  model: { sha256: string };
  frames: PoseFrame[];
}>(asset("original-landmarks"));
if (origLandmarks.model.sha256 !== plan.assets["pose-model"]!.sha256)
  throw new Error("Original model mismatch");
takes[ids[0]!] = {
  status: "preserved-original",
  requestId: (await json<{ requestId: string }>(asset("original-metadata")))
    .requestId,
  video: asset("original-output"),
  metrics: await json<Metrics>(asset("original-metrics")),
  frames: origLandmarks.frames,
};
const originalOverlay = path.join(
  path.dirname(plan.assets["original-landmarks"]!.source),
  "skeleton-overlay.mp4",
);
if (await exists(originalOverlay)) {
  const destination = path.join(review, "original-take-1-skeleton-overlay.mp4");
  if (!(await exists(destination)))
    await copyFile(originalOverlay, destination);
  if ((await hash(destination)) !== (await hash(originalOverlay)))
    throw new Error("Original overlay copy mismatch");
  takes[ids[0]!]!.overlay = destination;
}
for (const id of repeatIds) {
  const jobFile = path.join(dir, "jobs", id + ".json");
  if (!(await exists(jobFile))) {
    takes[id] = { status: "not-submitted" };
    continue;
  }
  const job = await json<{
    status: string;
    planSha256: string;
    requestId: string;
    raw?: { file: string; sha256: string };
  }>(jobFile);
  if (job.planSha256 !== sha256) throw new Error("Job/plan mismatch");
  takes[id] = { status: job.status, requestId: job.requestId };
  if (job.status !== "downloaded" || !job.raw) continue;
  const video = controlledAssetPath(dir, {
      ...plan.assets["original-output"]!,
      file: job.raw.file,
    }),
    videoSha256 = await hash(video);
  if (videoSha256 !== job.raw.sha256) throw new Error("Raw video changed");
  const cached = index[id];
  if (
    !cached ||
    cached.planSha256 !== sha256 ||
    cached.videoSha256 !== videoSha256 ||
    cached.modelSha256 !== plan.assets["pose-model"]!.sha256 ||
    !(await exists(path.join(dir, cached.folder, "metrics.json")))
  ) {
    const out = path.join(dir, "analyses", id);
    await mkdir(out, { recursive: true });
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/analyze-pose.ts",
        "--role",
        "candidate",
        "--video",
        video,
        "--truth",
        asset("procedural-truth"),
        "--model",
        plan.assets["pose-model"]!.file,
        "--output",
        out,
      ],
      { stdio: "inherit", env: { ...process.env, ASSET_ROOT: dir } },
    );
    const name = (await readdir(out))
      .filter((n) => n.startsWith("pose-"))
      .sort()
      .at(-1);
    if (!name) throw new Error("Missing detector output");
    index[id] = {
      folder: path.relative(dir, path.join(out, name)),
      video,
      videoSha256,
      planSha256: sha256,
      modelSha256: plan.assets["pose-model"]!.sha256,
    };
    await save(indexFile, index);
  }
  const folder = path.join(dir, index[id]!.folder),
    landmarks = await json<{ model: { sha256: string }; frames: PoseFrame[] }>(
      path.join(folder, "landmarks.json"),
    );
  if (landmarks.model.sha256 !== plan.assets["pose-model"]!.sha256)
    throw new Error("Detector model changed");
  Object.assign(takes[id]!, {
    video,
    metrics: await json<Metrics>(path.join(folder, "metrics.json")),
    frames: landmarks.frames,
    overlay: path.join(folder, "skeleton-overlay.mp4"),
  });
}
function comparison(files: string[], output: string) {
  if (awaitableExists.has(output)) return;
  const filters = files.map(
    (_, i) =>
      `[${i}:v]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,setpts=PTS-STARTPTS[p${i}]`,
  );
  filters.push(
    files.map((_, i) => `[p${i}]`).join("") +
      `hstack=inputs=${files.length}:shortest=1[out]`,
  );
  ffmpeg([
    ...files.flatMap((f) => ["-i", f]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-t",
    "5",
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    output,
  ]);
}
const awaitableExists = new Set(
  (await readdir(review)).map((f) => path.join(review, f)),
);
const videos: Array<{
  file: string;
  panels: string[];
  media: ReturnType<typeof probe>;
  sha256: string;
}> = [];
async function makeComparison(name: string, files: string[], panels: string[]) {
  const output = path.join(review, name + ".mp4");
  comparison(files, output);
  const contact = output.replace(/\.mp4$/, "-contact.png");
  if (!(await exists(contact)))
    ffmpeg([
      "-i",
      output,
      "-vf",
      `fps=2,scale=${files.length * 384}:216,tile=2x5`,
      "-frames:v",
      "1",
      contact,
    ]);
  videos.push({
    file: path.basename(output),
    panels,
    media: probe(output),
    sha256: await hash(output),
  });
}
for (const id of ids) {
  const t = takes[id]!;
  if (!t.video) continue;
  await makeComparison(
    id + "-reference-vs-generated",
    [asset("procedural-video"), t.video],
    ["reference", id],
  );
  if (t.overlay)
    await makeComparison(
      id + "-reference-generated-overlay",
      [asset("procedural-video"), t.video, t.overlay],
      ["reference", id, "candidate green / ground truth cyan"],
    );
}
if (ids.every((id) => takes[id]!.video))
  await makeComparison(
    "reference-and-three-takes",
    [asset("procedural-video"), ...ids.map((id) => takes[id]!.video!)],
    ["reference", ...ids],
  );

const scorecardFile = path.join(review, "visual-scorecard.json");
if (!(await exists(scorecardFile))) {
  const prior = await json<Record<string, unknown>>(asset("original-visual"));
  await save(
    scorecardFile,
    Object.fromEntries(
      ids.map((id, i) => [
        id,
        {
          scores: {
            photorealism: null,
            identity: null,
            anatomy: null,
            backgroundStability: null,
            cameraStability: null,
          },
          usableSeconds: null,
          majorArtifacts: [],
          observations: [],
          reviewMethod: null,
          fullBodyVisibleThroughout: null,
          rgbBoundsReviewComplete: false,
          humanPlaybackApproved: false,
          priorProvisionalReview:
            i === 0 ? prior["procedural-step-touch"] : null,
        },
      ]),
    ),
  );
}
type Visual = {
  scores: Record<string, number | null>;
  usableSeconds: number | null;
  majorArtifacts: string[];
  observations: string[];
  reviewMethod: string | null;
  fullBodyVisibleThroughout: boolean | null;
  rgbBoundsReviewComplete: boolean;
  humanPlaybackApproved: boolean;
};
const visual = await json<Record<string, Visual>>(scorecardFile);
function visualOutcome(v: Visual | undefined, requireHuman = true) {
  if (!v) return "inconclusive";
  if (
    v.majorArtifacts.length ||
    v.fullBodyVisibleThroughout === false ||
    Object.values(v.scores).some((n) => n !== null && n < 4) ||
    (v.usableSeconds !== null && v.usableSeconds < 4)
  )
    return "fail";
  if (
    (requireHuman && v.humanPlaybackApproved !== true) ||
    !v.reviewMethod ||
    !v.rgbBoundsReviewComplete ||
    v.fullBodyVisibleThroughout !== true ||
    !Number.isFinite(v.usableSeconds) ||
    plan.evaluation.separateVisualReview.metrics.some(
      (k) =>
        !Number.isFinite(v.scores[k]) || v.scores[k]! < 4 || v.scores[k]! > 5,
    )
  )
    return "inconclusive";
  return "pass";
}
const rows = Object.fromEntries(
  ids.map((id) => {
    const t = takes[id]!,
      assessment = t.metrics ? assessRepeat(t.metrics) : null,
      vo = visualOutcome(visual[id]);
    const numericOutcome =
      t.status === "failed"
        ? "fail"
        : (assessment?.numericOutcome ?? "inconclusive");
    return [
      id,
      {
        status: t.status,
        requestId: t.requestId ?? null,
        metrics: t.metrics ?? null,
        values: t.metrics ? repeatValues(t.metrics) : null,
        assessment,
        numericOutcome,
        provisionalVisualOutcome: visualOutcome(visual[id], false),
        visualOutcome: vo,
        combinedOutcome:
          numericOutcome === "fail" || vo === "fail"
            ? "fail"
            : numericOutcome === "pass" && vo === "pass"
              ? "pass"
              : "inconclusive",
        imageBounds: t.frames ? auditImageBounds(t.frames) : null,
        posthocLateralScaleSensitivity: t.frames
          ? lateralScaleDiagnostic(t.frames, truth.frames, 16 / 9)
          : null,
        rawVideo: t.video
          ? {
              file: path.relative(dir, t.video),
              sha256: null as string | null,
              media: probe(t.video),
            }
          : null,
      },
    ];
  }),
);
for (const row of Object.values(rows))
  if (row.rawVideo)
    row.rawVideo.sha256 = await hash(path.join(dir, row.rawVideo.file));
const values = Object.values(rows),
  keys = Object.keys(repeatValues(takes[ids[0]!]!.metrics!));
const distributions = Object.fromEntries(
  keys.map((key) => [
    key,
    distribution(
      values.map(
        (r) => r.values?.[key as keyof ReturnType<typeof repeatValues>] ?? null,
      ),
    ),
  ]),
);
const passCounts = {
  numeric: values.filter((r) => r.numericOutcome === "pass").length,
  provisionalVisual: values.filter((r) => r.provisionalVisualOutcome === "pass")
    .length,
  visual: values.filter((r) => r.visualOutcome === "pass").length,
  combined: values.filter((r) => r.combinedOutcome === "pass").length,
  denominator: 3,
};
const conclusion = values.some((r) => r.combinedOutcome === "fail")
  ? "inconsistent in this batch"
  : passCounts.combined === 3
    ? "initial consistency signal; general reliability unestablished"
    : "inconclusive pending required evidence and human playback review";
const httpDir = path.join(dir, "jobs", "http"),
  http = (await readdir(httpDir)).filter((f) => f.endsWith(".json"));
const events = await Promise.all(
  http.map(async (file) => ({
    file,
    ...(await json<{
      scope: string;
      request: { method: string; url: string };
      response: { status: number; headers: Record<string, string> };
    }>(path.join(httpDir, file))),
  })),
);
const submissions = events.filter(
  (e) => e.scope.startsWith("submit-") && e.request.method === "POST",
);
const billableEvidence = events
  .filter((e) => e.response.headers["x-fal-billable-units"])
  .map((e) => ({
    file: e.file,
    scope: e.scope,
    units: e.response.headers["x-fal-billable-units"],
  }));
const billableUnitsByRequest = Object.fromEntries(
  repeatIds.map((id) => {
    const units = [
      ...new Set(
        billableEvidence
          .filter((e) => e.scope === `collect-${id}`)
          .map((e) => Number(e.units)),
      ),
    ];
    return [
      id,
      units.length === 1 && Number.isFinite(units[0]) ? units[0]! : null,
    ];
  }),
);
const inferredNewCostUsd = Object.values(billableUnitsByRequest).every(
  (n) => n !== null,
)
  ? Math.round(
      Object.values(billableUnitsByRequest).reduce<number>(
        (sum, n) => sum + n!,
        0,
      ) *
        plan.pricing.usdPerOutputSecond *
        100,
    ) / 100
  : null;
// MP4 hashes can differ only because of metadata. Also inspect every decoded frame
// for exact duplication; distinct frames still do not establish independence.
const decodedHashes: Record<string, string[]> = {};
for (const id of ids)
  if (takes[id]!.video)
    decodedHashes[id] = execFileSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        takes[id]!.video!,
        "-an",
        "-f",
        "framemd5",
        "pipe:1",
      ],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter((s) => s && !s.startsWith("#"))
      .map((s) => s.split(",").at(-1)!.trim());
const duplicateChecks = ids.flatMap((id, i) =>
  ids
    .slice(i + 1)
    .filter((other) => decodedHashes[id] && decodedHashes[other])
    .map((other) => ({
      takes: [id, other],
      framesCompared: Math.min(
        decodedHashes[id]!.length,
        decodedHashes[other]!.length,
      ),
      exactlyMatchingFrames: decodedHashes[id]!.filter(
        (h, k) => h === decodedHashes[other]![k],
      ).length,
    })),
);
await save(path.join(review, "decoded-frame-hashes.json"), {
  method: "ffmpeg decoded native pixel format framemd5",
  hashes: decodedHashes,
  pairs: duplicateChecks,
  note: "Post-plan duplicate screening only. Distinct pixels do not establish independent stochastic samples.",
});
const provenance = Object.fromEntries(
  await Promise.all(
    [
      "src/experiments/repeatabilityReview.server.ts",
      "scripts/evaluate-repeatability.ts",
    ].map(async (f) => [f, digest(await readFile(f))]),
  ),
);
await save(path.join(review, "summary.json"), {
  planSha256: sha256,
  createdAt: new Date().toISOString(),
  conclusion,
  passCounts,
  distributions,
  takes: rows,
  visual,
  reviewVideos: videos,
  billing: {
    generationPosts: submissions.length,
    automaticRetries: 0,
    endpointFallbacks: 0,
    estimateUsd: 0.7,
    maximumApprovedUsd: 1,
    billableEvidence,
    billableUnitsByRequest,
    inferredNewCostUsd,
    actualInvoiceUsd: null,
  },
  reportingCodeHashes: provenance,
  decodedDuplicateChecks: duplicateChecks,
  limitations: plan.evaluation.interpretation,
});
await save(
  path.join(review, "image-bound-diagnostic.json"),
  Object.fromEntries(ids.map((id) => [id, rows[id]!.imageBounds])),
);
const n = (x: number | null | undefined, d = 4) =>
  x == null ? "unknown" : x.toFixed(d);
const table = ids
  .map((id) => {
    const r = rows[id]!,
      v = r.values;
    return `| ${id} | ${n(v?.adjustedJointError)} | ${n(v?.angleDegrees, 2)} | ${n(v?.onsetSeconds, 3)} | ${n(v?.phaseLagSeconds, 3)} | ${n(v?.lateralCorrelation, 3)} | ${n(v?.lateralAmplitudeRatio, 6)} | ${r.numericOutcome} | ${r.visualOutcome} |`;
  })
  .join("\n");
const failures = ids.flatMap(
  (id) =>
    rows[id]!.assessment?.checks.filter((c) => c.passed === false).map(
      (c) => `- **${id}: ${c.name}** = ${c.actual}; target ${c.target}.`,
    ) ?? [],
);
const preregisteredOutcomeNote = `## Preregistered gate and practical interpretation\n\n${failures.join("\n") || "No confirmed numeric failures."}\n\nThe strict numeric gate is ${passCounts.numeric}/3. Do not round a value onto the acceptance boundary or relax thresholds after seeing results. Provisional assistant visual passes: ${passCounts.provisionalVisual}/3; approved human playback remains ${passCounts.visual}/3 (pending is not rejection). Combined approval is pending for the original and fails for any numeric failure.\n\nPose shape and timing may be consistent while travel magnitude misses its limit. Inspect the failed metric rather than inferring that all motion transfer failed. Any further measurement calibration must be a labeled offline diagnostic and cannot overwrite these preregistered scores. Recommend reviewing lateral-scale sensitivity before paying for another experiment.\n\nProvider units imply a new-batch cost of ${inferredNewCostUsd === null ? "unknown" : `$${inferredNewCostUsd.toFixed(2)}`} at the approved rate; invoice reconciliation remains unavailable.\n\nDecoded-frame duplicate screening: ${duplicateChecks.map((p) => `${p.takes.join(" vs ")}: ${p.exactlyMatchingFrames}/${p.framesCompared} exactly matching frames`).join("; ")}. This screens exact duplicates only and does not prove independence.\n\n`;
await writeFile(
  path.join(review, "REPORT.md"),
  `# Procedural repeatability experiment\n\n**${conclusion}.** Numeric passes ${passCounts.numeric}/3; approved visual passes ${passCounts.visual}/3; combined passes ${passCounts.combined}/3. All scheduled takes are retained, including the preserved original; no best-of selection.\n\nPlan: ${sha256}. Original plan, input snapshots, detector and core evaluator remain unchanged. Two new five-second requests use identical image/video bytes, prompt and endpoint settings. No camera, framing, choreography or background changes.\n\n## Motion evaluation\n\n| Take | Adjusted joint error (torso lengths) | Angle error ° | Onset s | Phase lag s | Lateral correlation | Travel ratio | Numeric | Approved visual |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n${table}\n\nEvery candidate frame is analyzed with actual timestamps. Raw joint errors, distributions, detector confidence, lag curves, lateral motion and foot-contact/sliding diagnostics are retained in summary.json and individual analyses. Original numeric results are preserved. Primary review videos are unshifted; lag is a cyclic alignment diagnostic, not uniquely identified causal latency.\n\n## Across-take distributions\n\nAvailable values only are summarized below, with missing counts explicit; none are silently imputed.\n\n| Metric | Available / scheduled | Minimum | Median | Maximum |\n| --- | --- | --- | --- | --- |\n${Object.entries(
    distributions,
  )
    .map(
      ([k, v]) =>
        `| ${k} | ${v.available}/3 | ${n(v.min)} | ${n(v.median)} | ${n(v.max)} |`,
    )
    .join(
      "\n",
    )}\n\n## Image bounds and separate visual review\n\nAll 33 predicted landmarks are screened for missing/unreliable/off-image coordinates, with head/wrists/hands/ankles/feet summaries and exact timestamps in image-bound-diagnostic.json. Flags require RGB inspection; high confidence is not proof of visibility. Confirmed cropping is a major visual failure. Scores and full-body visibility are recorded separately in visual-scorecard.json; human playback approval is required.\n\n${ids.map((id) => `- **${id}:** ${visual[id]?.observations.join("; ") || "Visual review pending"}. Major artifacts: ${visual[id]?.majorArtifacts.join("; ") || "none recorded yet"}.`).join("\n")}\n\n## Cost and provider evidence\n\nRecorded chargeable POSTs: ${submissions.length}. Zero automatic generation retries or endpoint fallbacks. Approved new budget $1, estimate $0.70, original cost excluded. Provider billable-unit headers: ${billableEvidence.map((e) => `${e.scope}: ${e.units}`).join("; ") || "not yet available"}; at the approved $0.07/s quote, use one result unit record per request to infer cost, not a sum of repeated collection reads. Invoice billing remains unreconciled. Raw output bytes, request IDs, exact wire inputs and all available HTTP metadata remain in takes/ and jobs/.\n\n## Review artifacts\n\n${videos.map((v) => `- [${v.panels.join(" / ")}](${v.file}) — ${v.media.durationSeconds}s, ${v.media.fps} FPS; synchronized contact sheet beside it.`).join("\n")}\n\nVideos preserve aspect ratio, retain time zero and stop at the shorter input up to five seconds. Skeleton overlays use detected candidate joints in green and projected ground truth in cyan. Original overlay is copied from the original analysis; new overlays are generated by the unchanged local pipeline. Raw outputs are untouched.\n\n## Interpretation\n\nThree takes include a previously selected successful original and do not estimate a general success probability. Seeds and immutable provider weights are not exposed; repeated requests are not guaranteed independent. Any confirmed failure means inconsistent in this batch; missing evidence means inconclusive. An all-pass result supports only an initial consistency signal. Environment control requires a separate plan and budget; no additional jobs, M3, moving camera or multiple actors are authorized.\n`,
);
console.log(
  `Repeatability review: ${review}\n${conclusion}; numeric ${passCounts.numeric}/3, visual ${passCounts.visual}/3, combined ${passCounts.combined}/3.`,
);
const reportFile = path.join(review, "REPORT.md");
const contactRows = ids.map((id) => {
  const foot = rows[id]!.metrics?.evaluation.footContactAndSliding as
    | Record<
        string,
        {
          contactAgreement: number | null;
          estimatedImageStanceLateralSpeedTorsoLengthsPerSecond: number | null;
        }
      >
    | undefined;
  return `| ${id} | ${n(foot?.left?.contactAgreement, 3)} | ${n(foot?.right?.contactAgreement, 3)} | ${n(foot?.left?.estimatedImageStanceLateralSpeedTorsoLengthsPerSecond, 3)} | ${n(foot?.right?.estimatedImageStanceLateralSpeedTorsoLengthsPerSecond, 3)} |`;
});
const supplementaryDiagnostics = `## Foot contact and lateral-scale sensitivity\n\n| Take | Left contact agreement | Right contact agreement | Left stance lateral speed (torso lengths/s) | Right stance lateral speed |\n| --- | --- | --- | --- | --- |\n${contactRows.join("\n")}\n\nReference contacts are authored and stance drift is effectively zero. Generated contacts/speeds are image-based inference, not force, depth or verified physical sliding.\n\nThe following lateral diagnostic was added **after observing the failures**, to inspect sensitivity without changing acceptance:\n\n| Take | Screen-space travel ratio | Sealed first-torso-normalized ratio | Alternative median-torso ratio |\n| --- | --- | --- | --- |\n${ids
  .map((id) => {
    const d = rows[id]!.posthocLateralScaleSensitivity;
    return `| ${id} | ${n(d?.screenTravelRatio, 6)} | ${n(rows[id]!.values?.lateralAmplitudeRatio, 6)} | ${n(d?.posthocMedianTorsoRatio, 6)} |`;
  })
  .join(
    "\n",
  )}\n\nThe fixed first-frame torso scale mixes actual projected travel with detected body proportions. An alternative median scale can move a borderline value across 1.20; it does not revise the sealed first-frame score or establish which normalization best matches perception. Pixel travel also depends on framing and performer size. Calibrate this offline against known transformations before using a changed metric in a future preregistered experiment.\n\n`;
const reportText = await readFile(reportFile, "utf8");
await writeFile(
  reportFile,
  reportText
    .replace(
      "## Motion evaluation",
      preregisteredOutcomeNote + "## Motion evaluation",
    )
    .replace(
      "## Image bounds and separate visual review",
      supplementaryDiagnostics + "## Image bounds and separate visual review",
    ),
);
