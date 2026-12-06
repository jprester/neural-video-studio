// Run a session's worth of ComfyUI jobs back to back, so the GPU never idles
// between hand-queued runs. Each job goes through comfy-run.ts (same run
// manifest); a failed job is logged and the batch continues.
//
// yarn comfy:batch sessions/session-2.json [--server URL] [--only label,label]
//   [--dry-run]
//
// Plan format: { "gpuPrice": 2.69, "jobs": [ { "label", "workflow",
//   "upload": { "1.inputs.file": "path" }, "set": { "23.inputs.noise_seed": 1 } } ] }
// Relative upload paths resolve against the plan file's directory.
import path from "node:path";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { applyOverrides, type Workflow } from "../src/providers/comfy.server";

interface Job {
  label: string;
  workflow: string;
  upload?: Record<string, string>;
  set?: Record<string, string | number | boolean>;
  /** Upload an earlier job's output (e.g. chunk N-1's video for an extend). */
  previous?: { binding: string; job: string; node: string };
}
interface Plan {
  gpuPrice?: number;
  timeoutMin?: number;
  jobs: Job[];
}

export function jobArgs(job: Job, planDir: string, plan: Plan, server?: string) {
  const args = ["--workflow", job.workflow, "--label", job.label];
  if (server) args.push("--server", server);
  if (plan.gpuPrice !== undefined) args.push("--gpu-price", String(plan.gpuPrice));
  if (plan.timeoutMin !== undefined) args.push("--timeout-min", String(plan.timeoutMin));
  for (const [binding, file] of Object.entries(job.upload ?? {}))
    args.push("--upload", `${binding}=${path.resolve(planDir, file)}`);
  for (const [binding, value] of Object.entries(job.set ?? {}))
    args.push("--set", `${binding}=${JSON.stringify(value)}`);
  return args;
}

/** Newest run of `label` in runsDir: the downloaded output file of `node`. */
export async function latestOutput(runsDir: string, label: string, node: string) {
  const dirs = (await readdir(runsDir))
    .filter((d) => d.startsWith(`${label}-2`) && existsSync(path.join(runsDir, d, "run.json")))
    .sort();
  const dir = dirs.at(-1);
  if (!dir) throw new Error(`No run found for ${label}`);
  const run = JSON.parse(await readFile(path.join(runsDir, dir, "run.json"), "utf8")) as {
    status: { status_str: string };
    outputs: Array<{ node: string; file: string }>;
  };
  const output = run.outputs.find((o) => o.node === node);
  if (run.status.status_str !== "success" || !output)
    throw new Error(`${label}: latest run has no successful node ${node} output`);
  return path.join(runsDir, dir, output.file);
}

async function main() {
  const [planPath, ...rest] = process.argv.slice(2);
  if (!planPath) throw new Error("usage: comfy:batch PLAN.json [--server URL] [--only a,b] [--dry-run]");
  const opt = (flag: string) => {
    const i = rest.indexOf(flag);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const dryRun = rest.includes("--dry-run");
  const server = opt("--server") ?? process.env.COMFY_URL;
  const only = opt("--only")?.split(",");
  const plan = JSON.parse(await readFile(planPath, "utf8")) as Plan;
  const planDir = path.dirname(path.resolve(planPath));
  const jobs = plan.jobs.filter((j) => !only || only.includes(j.label));
  const labels = new Set<string>();
  // Validate everything before spending GPU time on the first job.
  for (const job of jobs) {
    if (labels.has(job.label)) throw new Error(`Duplicate label ${job.label}`);
    labels.add(job.label);
    if (!existsSync(job.workflow)) throw new Error(`${job.label}: missing workflow ${job.workflow}`);
    // Node ids and input names must exist (uploads get a placeholder value).
    applyOverrides(JSON.parse(await readFile(job.workflow, "utf8")) as Workflow, [
      ...Object.keys(job.upload ?? {}).map((b) => `${b}=x`),
      ...Object.entries(job.set ?? {}).map(([b, v]) => `${b}=${JSON.stringify(v)}`),
    ]);
    for (const file of Object.values(job.upload ?? {}))
      if (!existsSync(path.resolve(planDir, file)))
        throw new Error(`${job.label}: missing upload ${file}`);
    if (job.previous && !labels.has(job.previous.job) && !only)
      throw new Error(`${job.label}: previous job ${job.previous.job} must come earlier`);
  }
  console.log(`${jobs.length} jobs validated`);
  if (dryRun) {
    for (const job of jobs) console.log(job.label, jobArgs(job, planDir, plan, server).join(" "));
    return;
  }
  if (!server) throw new Error("--server (or COMFY_URL) is required");
  const runsDir = path.resolve("../../videos/neural-video-studio/runs");
  const results: Array<{ label: string; ok: boolean; seconds: number }> = [];
  for (const [i, job] of jobs.entries()) {
    console.log(`\n[${i + 1}/${jobs.length}] ${job.label}`);
    const started = Date.now();
    const args = jobArgs(job, planDir, plan, server);
    if (job.previous) {
      try {
        args.push("--upload", `${job.previous.binding}=${await latestOutput(runsDir, job.previous.job, job.previous.node)}`);
      } catch (e) {
        console.log(`skip: ${(e as Error).message}`);
        results.push({ label: job.label, ok: false, seconds: 0 });
        continue;
      }
    }
    const r = spawnSync("yarn", ["-s", "tsx", "scripts/comfy-run.ts", ...args], {
      stdio: "inherit",
    });
    results.push({ label: job.label, ok: r.status === 0, seconds: (Date.now() - started) / 1000 });
  }
  console.log("\nsummary");
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.seconds.toFixed(0).padStart(5)} s  ${r.label}`);
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("comfy-batch.ts")) await main();
