// Rebuild the enhanced experiment's first frames and capture every actor's joints.
import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { localBrowser } from "./lib/localBrowser";
import { hash, writeJson } from "./lib/media";
import type { ReferenceOptions } from "../src/rendering/realistic";

const root = path.resolve(
  process.env.MEDIA_ROOT ?? "../../videos/neural-video-studio",
  "experiments",
);
const source = path.join(root, "ltx-enhanced");
const out = path.resolve(process.argv[2] ?? path.join(root, "ltx-C"));
const sheets = path.resolve(
  process.env.ASSET_ROOT ?? "../../assets",
  "images/characters/gpt-image",
);
const cast: { id: string; sheet: string; look: string }[] = JSON.parse(
  await readFile(path.join(sheets, "characters.json"), "utf8"),
).characters;
const pairs: { id: string; passes: string[] }[] = JSON.parse(
  await readFile(path.join(source, "pairs.json"), "utf8"),
);
const session = await localBrowser();
try {
  for (const { id, passes } of pairs) {
    const dir = path.join(out, id);
    const pass = path.join(source, "passes", passes[1]!);
    const options: ReferenceOptions = JSON.parse(
      await readFile(path.join(pass, "manifest.json"), "utf8"),
    ).options;
    const page = await session.context.newPage();
    await page.goto(session.url + "capture.html");
    await page.waitForFunction(() => !!window.reference);
    await page.evaluate((o) => window.reference!.init(o), options);
    const { png, skeleton } = await page.evaluate(() =>
      window.reference!.render(0, "native"),
    );
    await page.close();
    const archived = await readFile(path.join(pass, "rgb/frames/000000.png"));
    assert.ok(
      archived.equals(Buffer.from(png.split(",")[1]!, "base64")),
      id + " frame zero changed",
    );
    const actors = [skeleton.joints, ...(skeleton.extraJoints ?? [])];
    assert.equal(options.proxyCast?.length, actors.length);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "layout.png"), archived);
    const references = [];
    for (const [i, joints] of actors.entries()) {
      const person = cast.find((c) => c.id === options.proxyCast![i]);
      assert.ok(person);
      const file = person.id + ".png";
      await copyFile(path.join(sheets, person.sheet), path.join(dir, file));
      references.push({ ...person, file, joints, x: joints.hips!.image[0] });
    }
    references.sort((a, b) => a.x - b.x);
    const prompt = [
      "Edit image 1 into a photorealistic sports photograph of fictional adult dancers in a sunlit dance studio with a wooden floor. Preserve the exact layout, camera, scale, lighting direction, limb positions and edge cropping. Use each following sheet only for the corresponding adult's identity, hair and outfit. No additional people, captions or panels.",
      ...references.map(
        (r, i) =>
          `Image ${i + 2}, ${references.length === 1 ? "solo" : ["left", "center", "right"][i]}: ${r.look}.`,
      ),
      options.framing === "legs"
        ? "Keep the low angle and crop. No heads or faces should appear."
        : "Keep the exact pose and a relaxed natural expression.",
    ].join(" ");
    await writeFile(path.join(dir, "prompt.txt"), prompt + "\n");
    const files = ["layout.png", ...references.map((r) => r.file)];
    await writeJson(path.join(dir, "batch.json"), {
      id,
      width: options.width,
      height: options.height,
      files,
      sha256: await Promise.all(files.map((f) => hash(path.join(dir, f)))),
      references,
    });
    console.log(
      id,
      files.join(" "),
      references.map((r) => r.x.toFixed(2)),
    );
  }
} finally {
  await session.close();
}
