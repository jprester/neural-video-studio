import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cameraAt, lensFov, moveProgress, describeCamera } from "../src/cinematography/moves";

const aim = new THREE.Vector3(0, 1, 0);
const base = new THREE.Vector3(0, 0, 5);
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("push starts at the base framing and ends closer; pull does the reverse", () => {
  const dist = (u: number, path: "push" | "pull") => cameraAt(u, aim, base, { path, amount: 0.4 }).position.distanceTo(aim);
  close(dist(0, "push"), 5);
  close(dist(1, "push"), 3);
  close(dist(0, "pull"), 3);
  close(dist(1, "pull"), 5);
});

test("crane rises around the aim point at constant distance; truck slides camera and target together", () => {
  const top = cameraAt(1, aim, base, { path: "crane", amount: 30 });
  close(top.position.distanceTo(aim), 5);
  close(top.position.y - aim.y, 5 * Math.sin(Math.PI / 6));
  const left = cameraAt(0, aim, base, { path: "truck", amount: 2 });
  const right = cameraAt(1, aim, base, { path: "truck", amount: 2 });
  close(right.position.x - left.position.x, 2);
  close(right.target.x - left.target.x, 2);
});

test("a move can run in a window of the shot", () => {
  const move = { path: "push" as const, from: 0.5, to: 1 };
  assert.equal(moveProgress(0.25, move), 0);
  assert.equal(moveProgress(0.75, move), 0.5);
  assert.equal(moveProgress(1, move), 1);
});

test("lens focal length maps to a full-frame vertical view; prompts describe the move", () => {
  close(lensFov(24), 53.13010235415598);
  assert.match(describeCamera({ path: "push" }, 85), /pushing in.*telephoto/);
});
