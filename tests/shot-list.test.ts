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
  barSeconds,
  hostedPrompt,
  neutralWording,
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
      ["--animation-start", o.animationStart], ["--animation-speed", o.animationSpeed], ["--in-place", o.inPlace], ["--elevation", o.elevation],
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

test("bars snap cuts to the nearest frame of each bar line, without drift", () => {
  // 126.3 BPM: a bar is 1.9002 s = 30.40 frames at 16 fps.
  const music = { file: "m.m4a", bpm: 126.3, start: 0 };
  const shot = { ...base.shots[0]!, duration: 0 };
  const shots = Array.from({ length: 10 }, (_, i) => ({ ...shot, id: `b${i}`, bars: 2 }));
  const p = validateProduction({ ...base, music, shots });
  const frames = p.shots.map((s) => cutFrames(s, p.fps));
  assert.deepEqual(frames.slice(0, 3), [61, 61, 60]);
  // 20 bars end on frame round(20 * 1.9002 * 16) = 608: rounding never accumulates.
  assert.equal(totalCutFrames(p), Math.round(20 * barSeconds(p) * 16));
  assert.equal(shots[0]!.duration, 0, "input is not mutated");
  // Mixed: a fixed-duration shot moves the bar position on.
  const mixed = validateProduction({ ...base, music, shots: [{ ...shot, id: "x", duration: 1 }, { ...shot, id: "y", bars: 1 }] });
  assert.equal(totalCutFrames(mixed), Math.round((1 + barSeconds(mixed)) * 16));
  assert.throws(() => validateProduction({ ...base, shots: [{ ...shot, bars: 2 }] }), /needs production music/);
  assert.throws(() => validateProduction({ ...base, shots: [{ ...base.shots[0]!, speed: 0 }] }), /speed must be > 0/);
});

test("checked-in shot lists are valid", () => {
  for (const f of ["golden-hour-v1", "golden-hour-v2", "golden-hour-v3", "golden-hour-v4", "golden-hour-v5", "golden-hour-v6", "golden-hour-v7"])
    validateProduction(JSON.parse(readFileSync(`shots/${f}.json`, "utf8")) as Production);
});

test("extras pass to the previs and name cast members left to right in the hosted prompt", () => {
  const p = validateProduction({
    ...base, fps: 24, cast: ["emma", "maya", "scarlett"],
    shots: [{ id: "t", motion: "m.bvh", duration: 2, action: "sways", speed: 1.1,
      extras: [{ x: 1.2 }, { x: -1.2, z: -0.4, motion: "n.bvh" }] }],
  });
  const shot = p.shots[0]!;
  const args = shotExportArgs(p, shot, 48);
  assert.equal(args[args.indexOf("--frames") + 1], "48");
  assert.deepEqual(JSON.parse(args[args.indexOf("--extras") + 1]!), [
    { animation: "m.bvh", x: 1.2, z: 0, animationStart: 0, animationSpeed: 1.1 },
    { animation: "n.bvh", x: -1.2, z: -0.4, animationStart: 0, animationSpeed: 1.1 },
  ]);
  const prompt = hostedPrompt(p, shot, { emma: "red leotard", maya: "mustard skirt", scarlett: "striped one-piece" });
  assert.match(prompt, /3 red mannequins/);
  assert.match(prompt, /the center one is the woman from Image 1 \(red leotard\)/);
  assert.match(prompt, /the right one is the woman from Image 2 \(mustard skirt\)/);
  assert.match(prompt, /the left one is the woman from Image 3 \(striped one-piece\)/);
  assert.match(prompt, /Action: sways\./);
});

test("extras need enough cast members", () => {
  assert.throws(
    () => validateProduction({ ...base, cast: ["emma"], shots: [{ id: "t", motion: "m.bvh", duration: 2, action: "a", extras: [{ x: 1 }] }] }),
    /1 extras need 2 cast members/,
  );
});

test("hosted prompts name left and right as seen on screen, flipped from behind", () => {
  const p = validateProduction({ ...base, fps: 24, cast: ["emma", "maya", "scarlett"],
    shots: [{ id: "t", motion: "m.bvh", duration: 2, action: "a", azimuth: 180, extras: [{ x: -1.2 }, { x: 1.2 }] }] });
  const prompt = hostedPrompt(p, p.shots[0]!, { emma: "red", maya: "yellow", scarlett: "striped" });
  assert.match(prompt, /the right one is the woman from Image 2 \(yellow\)/);
  assert.match(prompt, /seen from behind/);
});

test("neutral wording rewrites hip-focused phrasing and keeps the rest", () => {
  const out = neutralWording("the three women bump their hips side to side in sync with hands on their hips; red high-cut leotard");
  assert.equal(out, "the three women do side-to-side dance accents in sync with hands at their waist; red one-piece workout leotard");
  assert.equal(neutralWording("jumping jacks"), "jumping jacks");
});

test("enhanced X-Bot preview and export keep the same rig order, extras and motion", () => {
  const shot = { ...base.shots[0]!, extras: [{ x: -1 }, { x: 1, motion: "n.bvh" }] };
  const cast = ["emma", "scarlett", "isabella"];
  const p = validateProduction({ ...base, character: "models/mixamo/X-Bot.fbx", cast, shots: [shot] });
  const enhanced = { ...shot, enhancedProxy: true };
  const url = (file: string) => "/assets/" + file;
  const preview = shotRenderOptions(p, enhanced, url);
  assert.deepEqual(preview, { ...shotRenderOptions(p, shot, url), proxyCast: cast });
  assert.deepEqual(preview.extras?.map((e) => e.animation), [url("m.bvh"), url("n.bvh")]);
  const args = shotExportArgs(p, enhanced);
  const index = args.indexOf("--proxy-cast");
  assert.deepEqual(args.splice(index, 2), ["--proxy-cast", cast.join(",")]);
  assert.deepEqual(args, shotExportArgs(p, shot));
  assert.match(hostedPrompt(p, enhanced, { emma: "red", scarlett: "striped", isabella: "gold" }), /3 costumed mannequins/);
  const solo = { ...base.shots[0]!, enhancedProxy: true, cast: ["isabella"] };
  assert.deepEqual(shotRenderOptions(p, solo, url).proxyCast, ["isabella"]);
  assert.throws(() => validateProduction({ ...base, shots: [solo] }), /X-Bot/);
  assert.throws(() => validateProduction({ ...p, shots: [{ ...solo, cast: [] }] }), /needs a cast/);
  assert.throws(() => validateProduction({ ...p, shots: [{ ...solo, cast: ["unknown"] }] }), /needs a cast/);
});
