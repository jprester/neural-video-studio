import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inverseDepth,
  orbitAngle,
  scailAlbedo,
  scailDepthRange,
  scailLimbs,
  scailPalette,
  scailSlots,
} from "../src/rendering/passes";
import { applyOverrides, outputFiles } from "../src/providers/comfy.server";

test("SCAIL limbs reference populated slots and match palette length", () => {
  for (const [a, b] of scailLimbs) {
    assert.ok(a < scailSlots.length && b < scailSlots.length);
  }
  assert.equal(scailPalette(0, 1).length, scailLimbs.length);
  // One person uses the saturated palette; two people alternate.
  assert.deepEqual(scailPalette(0, 1)[0], [255, 20, 20]);
  assert.deepEqual(scailPalette(0, 2)[0], [255, 150, 150]);
  assert.deepEqual(scailPalette(1, 2)[0], [255, 20, 20]);
});

test("SCAIL albedo and depth range follow upstream formulas", () => {
  assert.deepEqual(scailAlbedo([0, 150, 255]), [0.15, 0.65, 1]);
  assert.deepEqual(scailDepthRange([3, 4]), { near: 3, far: 10 });
  assert.deepEqual(scailDepthRange([0.05, 18]), { near: 0.1, far: 20 });
});

test("inverse depth is bright near, dark far, clamped", () => {
  assert.equal(inverseDepth(1, 1, 10), 1);
  assert.equal(inverseDepth(10, 1, 10), 0);
  assert.ok(inverseDepth(2, 1, 10) > inverseDepth(5, 1, 10));
  assert.equal(inverseDepth(0.5, 1, 10), 1);
});

test("orbit arc is symmetric, eased and bounded", () => {
  const rad = (d: number) => (d * Math.PI) / 180;
  assert.ok(Math.abs(orbitAngle(0, 5, 30) - rad(-15)) < 1e-12);
  assert.ok(Math.abs(orbitAngle(5, 5, 30) - rad(15)) < 1e-12);
  assert.ok(Math.abs(orbitAngle(2.5, 5, 30)) < 1e-12);
  assert.equal(orbitAngle(9, 5, 30), orbitAngle(5, 5, 30));
});

test("ComfyUI overrides validate nodes/inputs and parse JSON", () => {
  const wf = {
    "3": { class_type: "KSampler", inputs: { seed: 1, text: "a" } },
  };
  const out = applyOverrides(wf, ["3.inputs.seed=42", "3.inputs.text=hello"]);
  assert.equal(out["3"]!.inputs.seed, 42);
  assert.equal(out["3"]!.inputs.text, "hello");
  assert.equal(wf["3"].inputs.seed, 1);
  assert.throws(() => applyOverrides(wf, ["9.inputs.seed=1"]), /Unknown node/);
  assert.throws(() => applyOverrides(wf, ["3.inputs.nope=1"]), /no input/);
});

test("ComfyUI output collection finds videos and images", () => {
  const files = outputFiles({
    "10": { gifs: [{ filename: "a.mp4", subfolder: "", type: "output" }] },
    "11": { images: [{ filename: "b.png", type: "temp" }], text: ["x"] },
  });
  assert.deepEqual(
    files.map((f) => [f.node, f.filename, f.type]),
    [
      ["10", "a.mp4", "output"],
      ["11", "b.png", "temp"],
    ],
  );
});

test("ComfyUI client round-trips against a fake server", async () => {
  const { createServer } = await import("node:http");
  const { comfyClient } = await import("../src/providers/comfy.server");
  const { mkdtemp, writeFile, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  let polls = 0;
  let queued: unknown;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    const send = (v: unknown) => res.end(JSON.stringify(v));
    if (req.url === "/upload/image")
      return send({
        name: body.includes("drive.mp4") ? "drive.mp4" : "x",
        subfolder: "",
        type: "input",
      });
    if (req.url === "/prompt") {
      queued = JSON.parse(body).prompt;
      return send({ prompt_id: "p1", node_errors: {} });
    }
    if (req.url === "/history/p1")
      return send(
        ++polls < 2
          ? {}
          : {
              p1: {
                status: { completed: true, status_str: "success" },
                outputs: {
                  "9": {
                    gifs: [
                      { filename: "out.mp4", subfolder: "", type: "output" },
                    ],
                  },
                },
              },
            },
      );
    if (req.url?.startsWith("/view?")) return res.end("VIDEO");
    res.statusCode = 404;
    res.end("no");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = (server.address() as { port: number }).port;
    const client = comfyClient(`http://127.0.0.1:${port}/`);
    const dir = await mkdtemp(path.join(tmpdir(), "comfy-"));
    await writeFile(path.join(dir, "drive.mp4"), "bytes");
    assert.equal(await client.upload(path.join(dir, "drive.mp4")), "drive.mp4");
    const id = await client.queue({ "1": { class_type: "X", inputs: {} } });
    const entry = await client.wait(id, 20_000);
    const [file] = outputFiles(entry.outputs);
    await client.download(file!, path.join(dir, "out.mp4"));
    assert.equal(await readFile(path.join(dir, "out.mp4"), "utf8"), "VIDEO");
    assert.deepEqual(queued, { "1": { class_type: "X", inputs: {} } });
  } finally {
    server.close();
  }
});
