// Run one ComfyUI workflow (API format) with file uploads and input
// overrides, download every output and record a reproducible run manifest.
//
// yarn comfy:run --server URL --workflow workflows/x.api.json \
//   --upload 12.inputs.video=/abs/driving.mp4 --set 3.inputs.seed=42 \
//   [--gpu-price 2.69] [--label scail-seed42] [--timeout-min 30]
//
// The run directory goes under ../../videos/neural-video-studio/runs/.
import path from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  applyOverrides,
  comfyClient,
  outputFiles,
  type Workflow,
} from "../src/providers/comfy.server";
import { hash, writeJson } from "./lib/media";

const single = new Map<string, string>();
const sets: string[] = [],
  uploads: string[] = [];
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!,
    value = process.argv[i + 1];
  if (value === undefined) throw new Error(`Missing value for ${flag}`);
  if (flag === "--set") sets.push(value);
  else if (flag === "--upload") uploads.push(value);
  else if (
    [
      "--server",
      "--workflow",
      "--gpu-price",
      "--label",
      "--timeout-min",
      "--output",
      "--gpu",
    ].includes(flag)
  )
    single.set(flag, value);
  else throw new Error(`Unknown flag ${flag}`);
}
const server = single.get("--server") || process.env.COMFY_URL;
const workflowPath = single.get("--workflow");
if (!server || !workflowPath)
  throw new Error("--server (or COMFY_URL) and --workflow are required");

const client = comfyClient(server);
const stats = await client.stats();
const workflow = JSON.parse(await readFile(workflowPath, "utf8")) as Workflow;

const uploaded: Array<{
  binding: string;
  local: string;
  sha256: string;
  remote: string;
}> = [];
for (const u of uploads) {
  const eq = u.indexOf("=");
  const binding = u.slice(0, eq),
    local = path.resolve(u.slice(eq + 1));
  const remote = await client.upload(local);
  uploaded.push({ binding, local, sha256: await hash(local), remote });
  sets.push(`${binding}=${JSON.stringify(remote)}`);
}
const prompt = applyOverrides(workflow, sets);

const label = single.get("--label") ? `${single.get("--label")}-` : "";
const dir = path.join(
  path.resolve(
    single.get("--output") || "../../videos/neural-video-studio/runs",
  ),
  `${label}${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 6)}`,
);
await mkdir(dir, { recursive: true });
await writeJson(path.join(dir, "prompt.json"), prompt);

const started = Date.now();
const id = await client.queue(prompt);
console.log(`queued ${id}`);
const entry = await client.wait(
  id,
  Number(single.get("--timeout-min") || 30) * 60_000,
  () => process.stdout.write("."),
);
const seconds = (Date.now() - started) / 1000;
console.log(`\n${entry.status.status_str} after ${seconds.toFixed(1)} s`);

const files = outputFiles(entry.outputs);
const downloaded: Array<{ node: string; file: string; sha256: string }> = [];
for (const f of files) {
  const destination = path.join(
    dir,
    `${f.node}-${f.filename.replace(/[\\/]/g, "_")}`,
  );
  await client.download(f, destination);
  downloaded.push({
    node: f.node,
    file: path.basename(destination),
    sha256: await hash(destination),
  });
}
const price = single.get("--gpu-price")
  ? Number(single.get("--gpu-price"))
  : null;
const commit = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
  } catch {
    return null;
  }
})();
await writeJson(path.join(dir, "run.json"), {
  createdAt: new Date(started).toISOString(),
  commit,
  workflow: { path: workflowPath, sha256: await hash(workflowPath) },
  overrides: sets,
  uploads: uploaded,
  promptId: id,
  status: entry.status,
  wallSeconds: seconds,
  gpu: single.get("--gpu") ?? stats?.devices?.[0]?.name ?? null,
  gpuPricePerHour: price,
  estimatedCostUsd:
    price === null ? null : +((price * seconds) / 3600).toFixed(4),
  comfy: stats?.system ?? null,
  outputs: downloaded,
});
console.log(dir);
if (entry.status.status_str === "error") process.exitCode = 1;
