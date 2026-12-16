import test from "node:test";
import assert from "node:assert/strict";
import {
  blocking,
  cuts,
  duration,
  fps,
  shotAt,
} from "../src/greeting/timeline";
import { frameCamera } from "../src/greeting/camera";
import { PerspectiveCamera } from "three";

test("Greeting cuts land on exact frame boundaries", () => {
  for (const [i, t] of cuts.entries()) {
    assert.equal(shotAt(t), i);
    if (i) assert.equal(shotAt(t - 1 / fps), i - 1);
  }
  assert.equal(duration * fps, 408);
});

test("Maya crosses the threshold in her single and stays screen left in the two-shot", () => {
  const camera = new PerspectiveCamera(30, 16 / 9, 0.05, 30);
  assert.ok(blocking(10, true).root.z < -1.85);
  assert.ok(blocking(13, true).root.z > -1.85);
  for (let f = 0; f < duration * fps; f++) {
    const t = f / fps;
    frameCamera(camera, t);
    camera.updateMatrixWorld();
    const [maya, scarlett] = [true, false].map((role) => {
      const actor = blocking(t, role);
      for (const side of [-1, 1]) assert.ok(actor.foot(side).y >= 0.08699);
      const head = actor.root.clone();
      head.y = 1.63;
      return head.project(camera);
    });
    for (const head of shotAt(t) === 3
      ? [maya, scarlett]
      : [shotAt(t) === 2 ? maya : scarlett]) {
      assert.ok(
        Math.abs(head.x) < 0.9 &&
          Math.abs(head.y) < 0.9 &&
          Math.abs(head.z) < 1,
        "frame " + f,
      );
    }
    if (t >= 13) assert.ok(maya.x < 0 && scarlett.x > 0);
  }
});
