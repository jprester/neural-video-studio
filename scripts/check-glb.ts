import path from "node:path";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { localBrowser, assetUrl } from "./lib/localBrowser";
const root = path.resolve(process.env.ASSET_ROOT || "../../assets"),
  asset = process.argv[2] || "derived/mixamo/jeniffer-jumping-jacks.glb";
const session = await localBrowser();
try {
  const page = await session.context.newPage();
  await page.goto(session.url + "capture.html");
  await page.waitForFunction(() => !!window.reference);
  const info = await page.evaluate(
    (options) => window.reference!.init(options),
    {
      character: assetUrl(root, asset),
      animation: assetUrl(root, asset),
      width: 640,
      height: 360,
      fps: 30,
      frames: 150,
      bpm: 126,
    },
  );
  for (const mode of ["native", "procedural"] as const) {
    const a = await page.evaluate(
      (mode) => window.reference!.render(37, mode),
      mode,
    );
    await page.evaluate((mode) => window.reference!.render(149, mode), mode);
    const b = await page.evaluate(
      (mode) => window.reference!.render(37, mode),
      mode,
    );
    assert.equal(a.png, b.png);
    await writeFile(
      `/tmp/nvs-glb-${mode}.png`,
      Buffer.from(a.png.split(",")[1]!, "base64"),
    );
  }
  console.log(
    JSON.stringify(
      {
        status: "pass",
        formats:
          "Textured, skinned GLB with embedded native clip plus procedural IK; deterministic reverse seek",
        info,
      },
      null,
      2,
    ),
  );
} finally {
  await session.close();
}
