import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameCount, frameTime } from '../src/timeline/time';
import { evaluateDance, knee, type Point } from '../src/animation/stepTouch';
import { PerspectiveCamera } from 'three';
import { evaluateCamera } from '../src/cinematography/camera';
test('camera modes evaluate without accumulated state', () => { const camera = new PerspectiveCamera(); evaluateCamera(camera, 0, 'wide-front'); const fixed = camera.position.clone(); evaluateCamera(camera, 5, 'wide-front'); assert.ok(camera.position.equals(fixed)); evaluateCamera(camera, 3, 'gentle-orbit'); const moving = camera.position.clone(); assert.ok(!moving.equals(fixed)); evaluateCamera(camera, 9, 'gentle-orbit'); evaluateCamera(camera, 3, 'gentle-orbit'); assert.ok(camera.position.equals(moving)); });
test('stance feet do not slide during their support beats', () => { for (let beat = 0; beat < 8; beat++) { const a = evaluateDance((beat + 0.1) * 60 / 126, 126), b = evaluateDance((beat + 0.9) * 60 / 126, 126); const leftSupports = beat % 4 === 0 || beat % 4 === 3; assert.deepEqual(leftSupports ? a.left : a.right, leftSupports ? b.left : b.right); } });
test('150 exclusive frame samples for five seconds', () => { assert.equal(frameCount(5, 30), 150); assert.equal(frameTime(149, 30), 149 / 30); assert.throws(() => frameTime(-1, 30)); assert.throws(() => frameCount(1.01, 30)); });
test('eight-beat loop repeats and evaluation is order independent', () => { for (const t of [0, 0.2, 1, 2.4]) { const a = evaluateDance(t, 126); evaluateDance(12, 126); assert.deepEqual(evaluateDance(t, 126), a); const b = evaluateDance(t + 8 * 60 / 126, 126); for (let i = 0; i < 3; i++) assert.ok(Math.abs(a.pelvis[i]! - b.pelvis[i]!) < 1e-12); } });
test('support feet grounded, reachable equal-length legs, continuous motion at 40–240 BPM', () => {
  for (const bpm of [40, 126, 240]) {
    let previous = evaluateDance(0, bpm);
    for (let n = 0; n <= 8000; n++) { const pose = evaluateDance(n / 1000, bpm); assert.equal(Math.min(pose.left[1], pose.right[1]), 0);
      for (const [i, foot] of [pose.left, pose.right].entries()) { const hip: Point = [pose.pelvis[0] + (i === 0 ? -0.115 : 0.115), pose.pelvis[1], 0]; const ankle: Point = [foot[0], foot[1] + 0.09, 0]; const k = knee(hip, ankle); for (const end of [hip, ankle]) assert.ok(Math.abs(Math.hypot(...end.map((v, j) => v - k[j]!)) - 0.47) < 1e-10); }
      for (const key of ['left', 'right', 'pelvis'] as const) for (let i = 0; i < 3; i++) assert.ok(Math.abs(pose[key][i]! - previous[key][i]!) < 0.005);
      previous = pose;
    }
  }
});
