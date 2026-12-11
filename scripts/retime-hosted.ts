// Reassemble existing takes, including old mixed-provider manifests. No network.
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { cutFrames, validateProduction } from "../src/timeline/shotList";
import { assembleHosted } from "./lib/assembleHosted";

const [file, out] = process.argv.slice(2);
if (!file || !out)
  throw Error("usage: yarn shots:retime hosted.json NEW_DIRECTORY");
interface RecordedShot {
  id: string;
  frames: number;
  previs: string;
  label: string;
  labels?: string[];
}
const manifest = JSON.parse(await readFile(file, "utf8")) as {
  production: string;
  shots: RecordedShot[];
};
const production = validateProduction(
  JSON.parse(await readFile(manifest.production, "utf8")),
);
if (production.shots.length !== manifest.shots.length)
  throw Error("Shot count changed");
const shots = manifest.shots.map((s, i) => {
  const shot = production.shots[i];
  if (s.id !== shot.id || s.frames !== cutFrames(shot, production.fps))
    throw Error("Cut changed: " + s.id);
  const video = (s.labels ?? [s.label])
    .map((l) => path.join(path.dirname(file), l + ".mp4"))
    .find((f) => existsSync(f));
  if (!video) throw Error("Missing take: " + s.id);
  return { ...s, video };
});
await mkdir(out);
await assembleHosted(production, shots, out);
