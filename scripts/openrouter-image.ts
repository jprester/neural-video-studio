// Compose a still (e.g. an image-to-video start frame) from reference images
// with an image model on OpenRouter (chat completions, image output).
//   node --import tsx scripts/openrouter-image.ts OUT.png "prompt" REF.png [REF.png ...] \
//     [--model google/gemini-nano-banana-3] [--aspect 16:9] [--env-file .env]
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const [out, prompt, ...refs] = positional;
if (!out || !prompt) throw new Error('usage: openrouter-image.ts OUT.png "prompt" REF.png...');
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("OPENROUTER_API_KEY required");
const model = flag("--model") ?? "google/gemini-nano-banana-3";

const images = await Promise.all(refs.map(async (f) => ({
  type: "image_url",
  image_url: { url: `data:image/png;base64,${(await readFile(f)).toString("base64")}` },
})));
const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
  method: "POST",
  headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    model,
    modalities: ["image", "text"],
    image_config: { aspect_ratio: flag("--aspect") ?? "16:9" },
    messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...images] }],
  }),
});
const body = (await res.json()) as any;
if (!res.ok) throw new Error(`${res.status}: ${JSON.stringify(body).slice(0, 800)}`);
const url: string | undefined = body.choices?.[0]?.message?.images?.[0]?.image_url?.url;
if (!url) throw new Error(`no image: ${JSON.stringify(body).slice(0, 800)}`);
await writeFile(out, Buffer.from(url.replace(/^data:[^,]+,/, ""), "base64"));
console.log(`saved ${out} (cost $${body.usage?.cost ?? "?"})`);
