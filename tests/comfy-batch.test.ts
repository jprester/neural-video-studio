import { test } from "node:test";
import assert from "node:assert/strict";
import { jobArgs } from "../scripts/comfy-batch";

test("batch job becomes comfy-run arguments with resolved uploads", () => {
  const args = jobArgs(
    {
      label: "a",
      workflow: "workflows/x.api.json",
      upload: { "1.inputs.file": "media/in.mp4" },
      set: { "23.inputs.noise_seed": 2, "11.inputs.text": "hi = there" },
    },
    "/plans",
    { gpuPrice: 2.69, jobs: [] },
    "https://pod",
  );
  assert.deepEqual(args, [
    "--workflow", "workflows/x.api.json", "--label", "a",
    "--server", "https://pod", "--gpu-price", "2.69",
    "--upload", "1.inputs.file=/plans/media/in.mp4",
    "--set", "23.inputs.noise_seed=2",
    "--set", '11.inputs.text="hi = there"',
  ]);
});
