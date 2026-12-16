// One image-to-video shot per invocation. Provider choice belongs to the run,
// not the historical fal endpoint in the original greeting plan.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { falClient } from "../src/providers/fal.server";
import { saveVideo } from "./lib/media";

const api = "https://openrouter.ai/api/v1";
const model = "x-ai/grok-imagine-video-1.5-lite";
const endpoint = "xai/grok-imagine-video/v1.5/lite/image-to-video";
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    provider: { type: "string", default: "openrouter" },
    "max-usd": { type: "string" },
    "dry-run": { type: "boolean" },
    "env-file": { type: "string" },
  },
});
const [file, index] = positionals;
const provider = values.provider;
if (provider !== "openrouter" && provider !== "fal")
  throw Error("Unknown provider");
if (positionals.length !== 2 || !/^[1-9]\d*$/.test(index))
  throw Error(
    "Usage: yarn grok:lite shots.json SHOT_NUMBER [--provider fal] [--max-usd USD]",
  );
const plan = JSON.parse(await readFile(file, "utf8"));
if (plan.endpoint && plan.endpoint !== endpoint)
  throw Error("Expected a Grok Lite plan");
const shot = plan.shots?.[Number(index) - 1];
const resolution = plan.resolution ?? "720p";
const rates: Record<string, number> = { "480p": 2, "720p": 3, "1080p": 14 };
if (
  !Number.isInteger(shot?.duration) ||
  shot.duration < 1 ||
  shot.duration > 15 ||
  typeof shot.prompt !== "string" ||
  !shot.prompt.trim() ||
  !Object.hasOwn(rates, resolution) ||
  !/\.png$/i.test(shot.image) ||
  (plan.generate_audio ?? false) !== false
)
  throw Error(
    "Expected a silent Grok Lite shot with a PNG, prompt and 1–15 whole seconds",
  );
const image = await readFile(path.resolve(path.dirname(file), shot.image));
const input = {
  prompt: shot.prompt,
  duration: shot.duration,
  resolution,
  generate_audio: false,
};
const dry = values["dry-run"] || values["max-usd"] === undefined;
const cap = Number(values["max-usd"]);
if (!dry && (!Number.isFinite(cap) || cap <= 0))
  throw Error("Invalid spending cap");
let cents = shot.duration * rates[resolution] + 1;
if (!dry && provider === "openrouter") {
  const response = await fetch(api + "/videos/models");
  if (!response.ok) throw Error("Price lookup failed");
  const catalog = (await response.json()) as {
    data: { id: string; pricing_skus: Record<string, string> }[];
  };
  const prices = catalog.data.find((m) => m.id === model)?.pricing_skus;
  const perSecond = Number(
    prices?.["cents_per_video_output_second_" + resolution],
  );
  const perImage = Number(prices?.cents_per_image_input);
  cents = shot.duration * perSecond + perImage;
  if (!(perSecond > 0 && perImage > 0 && Number.isFinite(cents)))
    throw Error("Unknown Grok Lite price");
}
console.log(
  dry ? "Dry run" : "Estimate",
  provider,
  provider === "fal" ? endpoint : model,
  shot.image,
  shot.duration + "s",
  resolution,
  "$" + (cents / 100).toFixed(2),
);
if (dry) process.exit(0);
if (cents / 100 > cap) throw Error("Estimate exceeds --max-usd");
if (values["env-file"]) process.loadEnvFile(values["env-file"]);
const key = process.env.OPENROUTER_API_KEY;
if (provider === "openrouter" && !key)
  throw Error("OPENROUTER_API_KEY required");
if (provider === "fal" && !process.env.FAL_KEY) throw Error("FAL_KEY required");
const headers = {
  Authorization: "Bearer " + key,
  "Content-Type": "application/json",
};
const parent = path.join(path.dirname(file), "grok-lite", provider);
await mkdir(parent, { recursive: true });
const dir = path.join(parent, "shot-" + index);
// Exclusive directory reserves this shot even if the POST result is unknown.
await mkdir(dir);
const output = path.join(dir, "take.mp4");
async function record(id: string) {
  await writeFile(
    path.join(dir, "job.json"),
    JSON.stringify(
      { provider, id, ...input, image: shot.image, cents },
      null,
      2,
    ),
  );
}
if (provider === "fal") {
  const client = falClient();
  const image_url = await client.storage.upload(
    new Blob([image], { type: "image/png" }),
  );
  const { request_id: requestId } = await falClient(true).queue.submit(
    endpoint,
    { input: { ...input, image_url } },
  );
  await record(requestId);
  while (
    (await client.queue.status(endpoint, { requestId })).status !== "COMPLETED"
  )
    await wait(5000);
  const result = await client.queue.result(endpoint, { requestId });
  const data = result.data as { video: { url: string } };
  await saveVideo(await fetch(data.video.url), output);
} else {
  const url = "data:image/png;base64," + image.toString("base64");
  const response = await fetch(api + "/videos", {
    method: "POST",
    redirect: "error",
    headers,
    body: JSON.stringify({
      ...input,
      model,
      aspect_ratio: "16:9",
      frame_images: [
        { type: "image_url", image_url: { url }, frame_type: "first_frame" },
      ],
    }),
  });
  if (!response.ok)
    throw Error("OpenRouter submission failed: " + response.status);
  const { id } = (await response.json()) as { id: string };
  if (!id) throw Error("Missing OpenRouter job ID");
  await record(id);
  const job = api + "/videos/" + encodeURIComponent(id);
  for (;;) {
    const status = await fetch(job, { headers });
    if (!status.ok) throw Error("OpenRouter status failed: " + status.status);
    const result = (await status.json()) as {
      status: string;
    };
    if (result.status === "completed") {
      // OpenRouter can return an unsigned URL that still requires authentication.
      // Keep credentials scoped to the known API endpoint.
      await saveVideo(await fetch(job + "/content", { headers }), output);
      break;
    }
    if (
      !["pending", "queued", "processing", "in_progress", "running"].includes(
        result.status,
      )
    )
      throw Error("OpenRouter job: " + result.status);
    await wait(5000);
  }
}
console.log(output);
