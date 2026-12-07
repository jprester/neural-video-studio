import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chunks,
  cutFrames,
  estimateGpu,
  promptFor,
  renderFrames,
  shotAt,
  leadFrames,
  shotExportArgs,
  shotRenderOptions,
  totalCutFrames,
  validateProduction,
  type Production,
} from "../src/timeline/shotList";

const base: Production = {
  title: "t", fps: 16, width: 832, height: 480, character: "c.fbx",
  performer: { description: "A dancer", reference: { front: "f.png" } },
  scene: "gray backdrop.",
  shots: [
    { id: "a", motion: "m.bvh", duration: 5, action: "jumps" },
    { id: "b", motion: "m.bvh", duration: 8, action: "bends", framing: "medium", camera: "orbit", start: 2, inPlace: true },
  ],
};

test("shots render in Wan chunks of 81 + 76k frames that cover the cut", () => {
  assert.equal(cutFrames(base.shots[0]!, 16), 80);
  assert.equal(renderFrames(base.shots[0]!, 16), 81);
  assert.equal(cutFrames(base.shots[1]!, 16), 128);
  assert.equal(renderFrames(base.shots[1]!, 16), 157);
  assert.deepEqual(chunks(base.shots[1]!, 16).map((c) => c.start), [0, 76]);
  assert.equal(renderFrames({ ...base.shots[0]!, duration: 15 }, 16), 81 + 76 * 3);
});

test("the edit skips up to 6 lead frames when the render has spare ones", () => {
  assert.equal(leadFrames(base.shots[0]!, 16), 1); // 81 rendered, 80 cut
  assert.equal(leadFrames(base.shots[1]!, 16), 6); // 157 rendered, 128 cut
  assert.equal(leadFrames({ ...base.shots[0]!, duration: 81 / 16 }, 16), 0);
});

test("edit timeline maps global frames to shot-local render frames", () => {
  assert.equal(totalCutFrames(base), 208);
  assert.deepEqual([shotAt(base, 0).shot.id, shotAt(base, 0).local], ["a", 1]);
  assert.deepEqual([shotAt(base, 79).shot.id, shotAt(base, 79).local], ["a", 80]);
  assert.deepEqual([shotAt(base, 80).shot.id, shotAt(base, 80).local], ["b", 6]);
  assert.deepEqual([shotAt(base, 999).shot.id, shotAt(base, 999).local], ["b", 133]);
});

test("previs render options and export flags describe the same shot", () => {
  for (const shot of base.shots) {
    const o = shotRenderOptions(base, shot, (f) => f);
    const flags = new Map<string, string>();
    const args = shotExportArgs(base, shot);
    for (let i = 0; i < args.length; i += 2) flags.set(args[i]!, args[i + 1]!);
    assert.equal(flags.get("--character"), o.character);
    assert.equal(flags.get("--animation"), o.animation);
    for (const [flag, value] of [
      ["--width", o.width], ["--height", o.height], ["--fps", o.fps], ["--frames", o.frames],
      ["--camera", o.cameraPath], ["--orbit-degrees", o.orbitDegrees], ["--framing", o.framing],
      ["--animation-start", o.animationStart], ["--in-place", o.inPlace],
    ] as const)
      assert.equal(flags.get(flag), String(value), flag);
  }
});

test("validation catches bad shot lists", () => {
  assert.throws(() => validateProduction({ ...base, shots: [base.shots[0]!, base.shots[0]!] }), /duplicate/);
  assert.throws(() => validateProduction({ ...base, shots: [{ ...base.shots[0]!, duration: 1.03 }] }), /whole frames/);
  assert.throws(() => validateProduction({ ...base, width: 840 }), /multiples of 32/);
  assert.throws(
    () => validateProduction({ ...base, performer: { description: "x", reference: { front: "f", side: "s" } } }),
    /all four views/,
  );
});

test("prompt carries performer, action, framing and scene", () => {
  const p = promptFor(base, base.shots[1]!);
  assert.match(p, /^A dancer, bends, waist-up shot at eye level/);
  assert.match(p, /gray backdrop\./);
  assert.equal(estimateGpu(base).chunks, 3);
});

test("checked-in shot lists are valid", () => {
  validateProduction(JSON.parse(readFileSync("shots/golden-hour-v1.json", "utf8")) as Production);
});
