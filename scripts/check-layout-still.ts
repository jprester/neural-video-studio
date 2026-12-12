// Usage: node --import tsx scripts/check-layout-still.ts BATCH_DIR IMAGE OUT_PREFIX [...]
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { hash, probe, writeJson } from "./lib/media";
import {
  alignStill,
  confident,
  type Layout,
} from "../src/evaluation/stillAlignment";
import { connections, poseIndices } from "../src/evaluation/types";
const jobs = process.argv.slice(2);
if (!jobs.length || jobs.length % 3)
  throw Error("Expected BATCH_DIR IMAGE OUT_PREFIX per candidate");
const session = await localBrowser();
try {
  const page = await session.context.newPage();
  await page.goto(session.url + "pose.html");
  await page.waitForFunction(() => !!window.poseTool);
  await page.evaluate(
    (model) => window.poseTool!.init(model, true),
    assetUrl(
      path.resolve(process.env.ASSET_ROOT ?? "../../assets"),
      "models/mediapipe/pose_landmarker_full.task",
    ),
  );
  while (jobs.length) {
    const dir = jobs.shift()!,
      file = jobs.shift()!,
      out = jobs.shift()!;
    const layout: Layout = JSON.parse(
      await readFile(path.join(dir, "batch.json"), "utf8"),
    );
    const info = probe(file);
    const url =
      "data:image/" +
      (info.codec === "mjpeg" ? "jpeg" : info.codec) +
      ";base64," +
      (await readFile(file)).toString("base64");
    const full = await page.evaluate((png) => window.poseTool!.still(png), url);
    let poses = full;
    if (full.length < layout.references.length) {
      // Detector suppression can merge nearby athletes. Give each its own
      // window, accepting only hips inside the corresponding screen region.
      const centers = layout.references
        .map((a) => a.joints.hips!.image[0])
        .sort((a, b) => a - b);
      const crops = await page.evaluate(
        async ({ url, centers }) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const results = [];
          for (const [i, cx] of centers.entries()) {
            const left = i === 0 ? 0 : (centers[i - 1]! + cx) / 2;
            const right =
              i === centers.length - 1 ? 1 : (centers[i + 1]! + cx) / 2;
            const x = Math.round(Math.max(0, left - 0.018) * img.width);
            const width =
              Math.round(Math.min(1, right + 0.018) * img.width) - x;
            if (width < 1) continue;
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = img.height;
            canvas.getContext("2d")!.drawImage(img, -x, 0);
            const people = await window.poseTool!.still(canvas.toDataURL());
            for (const pose of people) {
              const hips =
                (x + ((pose[23]!.x + pose[24]!.x) * width) / 2) / img.width;
              if (hips >= left && hips < right)
                results.push(
                  pose.map((p) => ({ ...p, x: (x + p.x * width) / img.width })),
                );
            }
          }
          return results;
        },
        { url, centers },
      );
      if (crops.length > full.length) poses = crops;
    }
    const result = alignStill(layout, poses);
    const aspectError = Math.abs(
      info.width / info.height / (layout.width / layout.height) - 1,
    );
    if (aspectError > 0.01) result.status = "FAIL";
    const detected = poses.map((pose) =>
      Object.fromEntries(
        Object.entries(poseIndices)
          .filter(([, i]) => confident(pose[i]))
          .map(([k, i]) => [k, [pose[i]!.x, pose[i]!.y]]),
      ),
    );
    const truth = layout.references.map((a) =>
      Object.fromEntries(
        Object.entries(a.joints).map(([k, j]) => [k, j.image]),
      ),
    );
    const png = await page.evaluate(
      async ({ truth, detected, url, connections, width, height }) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const c = canvas.getContext("2d")!;
        c.drawImage(img, 0, 0, width, height);
        for (const [group, color] of [
          [truth, "#00dcff"],
          [detected, "#ff4081"],
        ] as const) {
          c.strokeStyle = c.fillStyle = color;
          c.lineWidth = 2;
          for (const actor of group) {
            for (const [a, b] of connections) {
              const p = actor[a],
                q = actor[b];
              if (!p || !q) continue;
              c.beginPath();
              c.moveTo(p[0]! * width, p[1]! * height);
              c.lineTo(q[0]! * width, q[1]! * height);
              c.stroke();
            }
            for (const p of Object.values(actor)) {
              c.beginPath();
              c.arc(p[0]! * width, p[1]! * height, 4, 0, 2 * Math.PI);
              c.fill();
            }
          }
        }
        return canvas.toDataURL();
      },
      {
        truth,
        detected,
        url,
        connections,
        width: layout.width,
        height: layout.height,
      },
    );
    await mkdir(path.dirname(out), { recursive: true });
    await writeJson(out + ".json", {
      file,
      sha256: await hash(file),
      aspectError,
      fullDetections: full.length,
      ...result,
      poses,
    });
    await writeFile(
      out + "-overlay.png",
      Buffer.from(png.split(",")[1]!, "base64"),
    );
    console.log(
      path.basename(out),
      result.status,
      result.detected,
      result.people.map((p) => [
        p.id,
        p.errors.length,
        p.median?.toFixed(1),
        p.worst?.toFixed(1),
      ]),
    );
  }
} finally {
  await session.close();
}
