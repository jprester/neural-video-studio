import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("Grok Lite defaults to OpenRouter even for the historical fal plan and never retries a failed POST", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "grok-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plan = path.join(dir, "shots.json");
  const mock = path.join(dir, "mock.mjs");
  writeFileSync(path.join(dir, "start.png"), "test");
  writeFileSync(
    plan,
    JSON.stringify({
      endpoint: "xai/grok-imagine-video/v1.5/lite/image-to-video",
      shots: [{ duration: 5, prompt: "wave", image: "start.png" }],
    }),
  );
  writeFileSync(
    mock,
    `
 globalThis.fetch=async (url,options)=>{
   console.log('fetch',url)
   if(url==='https://openrouter.ai/api/v1/videos/models')
     return Response.json({data:[{id:'x-ai/grok-imagine-video-1.5-lite',pricing_skus:{cents_per_image_input:'1',cents_per_video_output_second_720p:'3'}}]})
   if(url==='https://openrouter.ai/api/v1/videos' && options.method==='POST'){
     console.log('submit', JSON.parse(options.body).frame_images[0].frame_type)
     return new Response(null,{status:503})
   }
   throw Error('unexpected network call')
 }
 `,
  );
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--import",
        mock,
        "scripts/grok-lite.ts",
        plan,
        "1",
        ...args,
      ],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          OPENROUTER_API_KEY: "fake",
          FAL_KEY: "fake",
        },
      },
    );
  const preview = run();
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Dry run openrouter .*0\.16/);
  assert.doesNotMatch(preview.stdout, /fetch/);
  const fallback = run("--provider", "fal", "--dry-run");
  assert.equal(fallback.status, 0, fallback.stderr);
  assert.match(fallback.stdout, /Dry run fal xai\//);
  assert.doesNotMatch(fallback.stdout, /fetch/);
  for (const provider of ["openrouter", "fal"]) {
    const capped = run("--provider", provider, "--max-usd", "0.15");
    assert.match(capped.stderr, /exceeds/);
    assert.doesNotMatch(capped.stdout, /submit/);
  }
  const failure = run("--max-usd", "0.16");
  assert.match(failure.stderr, /submission failed: 503/);
  assert.match(failure.stdout, /submit first_frame/);
  assert.equal(failure.stdout.match(/fetch /g)?.length, 2);
  const repeated = run("--max-usd", "0.16");
  assert.match(repeated.stderr, /EEXIST/);
  assert.doesNotMatch(repeated.stdout, /submit/);
});
