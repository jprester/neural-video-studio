import path from "node:path";
import os from "node:os";
import {
  mkdir,
  readFile,
  writeFile,
  copyFile,
  readdir,
  stat,
  readlink,
} from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import {
  localImageArgs,
  type LocalImageRequest,
} from "../src/providers/localImage.server";
import { verifyRepeatabilityPlan } from "../src/experiments/repeatabilityPlan.server";
import { hash, probe } from "./lib/media";
const run = promisify(execFile);
const root = path.resolve(
    process.argv[2] || "../../videos/neural-video-studio",
  ),
  relative = path.relative(process.cwd(), root);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Image artifacts must stay outside repository");
const parentDir = path.resolve(
    "../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6",
  ),
  parent = await verifyRepeatabilityPlan(parentDir);
const compositionDir = path.resolve(
  "../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953",
);
const createdAt = new Date().toISOString(),
  dir = path.join(
    root,
    `studio-keyframes-${createdAt.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
  );
const snapshot = path.join(
    os.homedir(),
    ".cache/huggingface/hub/models--filipstrand--Z-Image-Turbo-mflux-4bit/snapshots/b3a8f31115a11f2f9e2fa0bfbc8d78dcc3e6568b",
  ),
  wrapper = path.join(os.homedir(), ".local/bin/img");
await stat(snapshot);
await mkdir(path.join(dir, "inputs"), { recursive: true });
for (const [source, name] of [
  [path.join(parentDir, parent.plan.assets.identity!.file), "identity.png"],
  [
    path.join(compositionDir, "studio-composition-target.png"),
    "composition.png",
  ],
  [path.join(compositionDir, "studio-composition.json"), "composition.json"],
  [
    path.join(compositionDir, "inputs/source-ground-truth.json"),
    "ground-truth.json",
  ],
  [
    path.join(parentDir, parent.plan.assets["pose-model"]!.file),
    "pose_landmarker_full.task",
  ],
])
  await copyFile(source!, path.join(dir, "inputs", name!));
const prompt =
  "Photorealistic full-body photograph of one fictional adult female aerobics instructor, preserving the woman in the initialization image whenever present: facial features, brown hair in a high ponytail with bangs, burgundy sleeveless leotard, burgundy wristbands and leg warmers, white athletic sneakers. Standing facing straight toward a stationary level camera, entire head and both shoes visible, arms relaxed beside hips, feet slightly apart. She occupies approximately 83 percent of the picture height. A real quiet aerobics studio with pale grey-green plaster rear wall, large tall rectangular dark teal window frames whose upper edges extend above the image, light honey-colored wood floor with straight perspective seams. The horizontal floor-wall junction lies approximately 70 percent down the picture; window bottom edges are approximately one third down the picture. Soft daylight from upper camera left with a coherent shadow on the floor to the right. Natural skin, realistic hands, photographic materials and subtle light. Preserve the reference composition and body pose. One person, one continuous room, no mirrors, no text or logos, no extra limbs.";
const candidates = [
  {
    id: "identity-strong",
    input: "identity.png",
    strength: 0.75,
    purpose:
      "Test identity retention and whether studio can replace neutral background",
  },
  {
    id: "identity-flexible",
    input: "identity.png",
    strength: 0.45,
    purpose: "Test more scene freedom and resulting identity/layout drift",
  },
  {
    id: "composition-guided",
    input: "composition.png",
    strength: 0.55,
    purpose:
      "Test studio composition; approved identity is not independently supplied to this arm",
  },
];
const inventory: Record<string, { bytes: number; link: string | null }> = {};
async function inventoryFiles(folder: string) {
  for (const name of await readdir(folder)) {
    const f = path.join(folder, name),
      s = await stat(f);
    if (s.isDirectory()) await inventoryFiles(f);
    else {
      let link: string | null = null;
      try {
        link = await readlink(f);
      } catch {}
      inventory[path.relative(snapshot, f)] = { bytes: s.size, link };
    }
  }
}
await inventoryFiles(snapshot);
const version = await run(
  path.join(os.homedir(), ".local/share/uv/tools/mflux/bin/python"),
  [
    "-c",
    "from importlib.metadata import version; import json; print(json.dumps({k:version(k) for k in ['mflux','mlx','transformers']}))",
  ],
);
const plan = {
  schemaVersion: 1,
  createdAt,
  parentPlanSha256: parent.sha256,
  scope:
    "Offline image-conditioning feasibility; not paid-generation approval or an identity guarantee",
  paidRequests: 0,
  model: {
    snapshot,
    revision: path.basename(snapshot),
    files: inventory,
    versions: JSON.parse(version.stdout),
  },
  wrapper: { file: wrapper, sha256: await hash(wrapper) },
  settings: {
    width: 1280,
    height: 720,
    steps: 9,
    seed: 61124,
    negativePrompt: null,
    guidance: "Forced to 0 by the installed distilled model",
    offline: true,
  },
  capabilities: {
    singleInitImage: true,
    separateIdentityAndCompositionReferences: false,
    maskOrIdentityLock: false,
  },
  prompt,
  candidates,
  inputs: Object.fromEntries(
    await Promise.all(
      (await readdir(path.join(dir, "inputs"))).map(async (f) => [
        f,
        await hash(path.join(dir, "inputs", f)),
      ]),
    ),
  ),
  acceptance:
    "Review full-body framing, initial pose, approved identity/outfit, studio layout and lighting separately; no paid plan if a candidate fails an essential criterion. Candidate selection and any differences are explicit. Human image approval remains required.",
  sourceCodeHashes: Object.fromEntries(
    await Promise.all(
      [
        "src/providers/localImage.server.ts",
        "scripts/prepare-studio-keyframes.ts",
      ].map(async (f) => [f, await hash(f)]),
    ),
  ),
};
await writeFile(
  path.join(dir, "local-plan.json"),
  JSON.stringify(plan, null, 2) + "\n",
  { flag: "wx", mode: 0o444 },
);
console.log(
  `Local image-conditioning test: ${dir}\nCached model only; three bounded attempts; zero paid requests.`,
);
for (const c of candidates) {
  const out = path.join(dir, c.id);
  await mkdir(out);
  const request: LocalImageRequest = {
    prompt,
    inputImage: path.join(dir, "inputs", c.input),
    outputImage: path.join(out, "candidate.png"),
    strength: c.strength,
    seed: 61124,
    width: 1280,
    height: 720,
  };
  const args = localImageArgs(request),
    startedAt = new Date().toISOString();
  await writeFile(
    path.join(out, "request.json"),
    JSON.stringify(
      {
        request,
        args,
        startedAt,
        modelSnapshot: snapshot,
        environment: {
          HF_HUB_OFFLINE: "1",
          TRANSFORMERS_OFFLINE: "1",
          IMG_MODEL: snapshot,
        },
        purpose: c.purpose,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Generating ${c.id}; init strength ${c.strength}, seed 61124`);
  try {
    const result = await run(wrapper, args, {
      env: {
        ...process.env,
        HF_HUB_OFFLINE: "1",
        TRANSFORMERS_OFFLINE: "1",
        IMG_MODEL: snapshot,
      },
      maxBuffer: 1024 * 1024,
    });
    await writeFile(path.join(out, "stdout.log"), result.stdout);
    await writeFile(path.join(out, "stderr.log"), result.stderr);
    await writeFile(
      path.join(out, "result.json"),
      JSON.stringify(
        {
          status: "generated",
          finishedAt: new Date().toISOString(),
          sha256: await hash(request.outputImage),
          media: probe(request.outputImage),
          humanApproved: false,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(`${c.id}: generated`);
  } catch (error) {
    const e = error as {
      message: string;
      stdout?: string;
      stderr?: string;
      code?: number | string;
    };
    await writeFile(
      path.join(out, "failure.json"),
      JSON.stringify(
        {
          status: "failed",
          message: e.message,
          stdout: e.stdout,
          stderr: e.stderr,
          code: e.code,
          automaticRetry: false,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(`${c.id}: failed; no automatic retry, see failure.json`);
  }
}
await verifyRepeatabilityPlan(parentDir);
console.log(`Local candidates preserved for review: ${dir}`);
