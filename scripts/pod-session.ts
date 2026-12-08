// One GPU session for a compiled production, after the pod exists.
//
//   yarn session pack                       # prints the pod bundle (base64 tar.gz of pod/ + interp.py)
//   yarn session run shots/NAME.json --pod POD_ID [--skip-batch] [--no-post]
//
// The pod is created, bootstrapped and terminated through the RunPod tools,
// always with a quoted price first. Bootstrap = unpack the bundle in /workspace,
// then `bash bootstrap.sh PROFILE MINUTES post`. `run` then:
//   1. waits until ComfyUI lists every model the session's workflows load,
//   2. runs the batch (comfy:batch), 3. assembles locally (shots:assemble),
//   4. uploads final.mp4 + cuts.txt and starts post.sh on the pod
//      (SeedVR2 upscale per shot + RIFE 2x fps), 5. downloads final-up.mp4.
// Env: COMFY_TOKEN (ComfyUI password), XFER_TOKEN (file server). Neither is logged.
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { readFile, writeFile } from "node:fs/promises";
import { comfyClient } from "../src/providers/comfy.server";

const [cmd, file] = process.argv.slice(2);
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const has = (name: string) => process.argv.includes(name);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(11, 19);
const log = (msg: string) => console.log(`${stamp()} ${msg}`);

if (cmd === "pack") {
  const out = execFileSync("tar", [
    "--no-xattrs", "--no-mac-metadata", "-cf", "-",
    "-C", "pod", "bootstrap.sh", "setup-models.sh", "post.sh", "xfer.py",
    "-C", "../scripts/rife", "interp.py",
  ], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  const b64 = gzipSync(out).toString("base64");
  if (b64.length > 16_000) throw new Error(`bundle ${b64.length} chars exceeds the 16 KB exec env limit`);
  console.log(b64);
  process.exit(0);
}
if (cmd !== "run" || !file) throw new Error("usage: pod-session.ts pack | run shots/NAME.json --pod ID [--skip-batch] [--no-post]");

const pod = flag("--pod");
if (!pod) throw new Error("--pod ID required");
const comfyToken = process.env.COMFY_TOKEN, xferToken = process.env.XFER_TOKEN;
if (!comfyToken || !xferToken) throw new Error("COMFY_TOKEN and XFER_TOKEN must be set");
const comfyUrl = `https://${pod}-8188.proxy.runpod.net`;
const xferUrl = `https://${pod}-8000.proxy.runpod.net`;
const name = path.basename(file, ".json");
const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio");
const prod = path.join(mediaRoot, "productions", name);
const sessionPath = path.join(prod, "session.json");

/** Model files every workflow in the session loads, by ComfyUI folder. */
async function requiredModels() {
  const session = JSON.parse(await readFile(sessionPath, "utf8")) as { jobs: { workflow: string }[] };
  const folders: Record<string, string> = {
    unet_name: "diffusion_models", lora_name: "loras", vae_name: "vae",
    clip_name: "text_encoders", ckpt_name: "checkpoints",
  };
  const need = new Map<string, string>();
  for (const wf of new Set(session.jobs.map((j) => j.workflow))) {
    const graph = JSON.parse(await readFile(wf, "utf8")) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    for (const node of Object.values(graph))
      for (const [k, v] of Object.entries(node.inputs))
        if (typeof v === "string" && v.endsWith(".safetensors"))
          need.set(v, node.class_type === "CLIPVisionLoader" ? "clip_vision" : folders[k] ?? "checkpoints");
  }
  return need;
}

async function waitForModels() {
  const client = comfyClient(comfyUrl, comfyToken);
  const need = await requiredModels();
  for (let i = 0; i < 120; i++) {
    const missing: string[] = [];
    for (const [model, folder] of need) {
      const listed = await client.models(folder).catch(() => [] as string[]);
      if (!listed.includes(model)) missing.push(model);
    }
    if (!missing.length) return log(`all ${need.size} models listed`);
    if (i % 4 === 0) log(`waiting for ${missing.length}/${need.size} models: ${missing.join(", ")}`);
    await sleep(15_000);
  }
  throw new Error("models not ready after 30 min");
}

async function xfer(method: string, p: string, body?: Buffer) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(xferUrl + p, {
        method, body: body ? new Uint8Array(body) : undefined, headers: { "X-Token": xferToken! }, signal: AbortSignal.timeout(600_000),
      });
      return res;
    } catch (e) {
      if (attempt >= 4 || method === "POST") throw e;
      await sleep(3000 * (attempt + 1));
    }
  }
}

function run(command: string, args: string[]) {
  const r = spawnSync(command, args, { stdio: "inherit", env: { ...process.env, COMFY_URL: comfyUrl } });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${r.status})`);
}

if (!has("--skip-batch")) {
  await waitForModels();
  log("batch");
  run("yarn", ["-s", "comfy:batch", sessionPath]);
}
log("assemble");
run("yarn", ["-s", "shots:assemble", file]);

if (!has("--no-post")) {
  // ComfyUI keeps the last model in VRAM; SeedVR2 needs that memory.
  await comfyClient(comfyUrl, comfyToken).free();
  await sleep(5000);
  for (const f of ["final.mp4", "cuts.txt"]) {
    const res = await xfer("PUT", `/${f}`, await readFile(path.join(prod, f)));
    if (res.status !== 201) throw new Error(`upload ${f}: ${res.status}`);
  }
  const started = await xfer("POST", "/run/post");
  if (started.status !== 202) throw new Error(`start post: ${started.status}`);
  log("post-processing on the pod (SeedVR2 + RIFE)");
  let last = "";
  for (;;) {
    await sleep(20_000);
    const res = await xfer("GET", "/post.log").catch(() => null);
    if (!res?.ok) continue;
    const text = await res.text();
    const lines = text.trim().split("\n");
    const tail = lines.at(-1) ?? "";
    if (tail !== last) { log(`post: ${tail}`); last = tail; }
    if (text.includes("POST-OK")) break;
    if (/FAIL|Traceback|Error/.test(text)) throw new Error(`post.sh failed:\n${lines.slice(-8).join("\n")}`);
  }
  const out = await xfer("GET", "/final-up.mp4");
  if (!out.ok) throw new Error(`download final-up.mp4: ${out.status}`);
  const dest = path.join(prod, "final-up-32fps.mp4");
  await writeFile(dest, Buffer.from(await out.arrayBuffer()));
  log(`done: ${dest}`);
}
log("SESSION-DONE (terminate the pod now)");
