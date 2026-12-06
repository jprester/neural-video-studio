import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { basis, cmuJoints } from "../src/animation/bvhMotion";
import { joints } from "../src/characters/boneMap";

const close = (a: THREE.Vector3, b: THREE.Vector3) =>
  assert.ok(a.distanceTo(b) < 1e-6, `${a.toArray()} != ${b.toArray()}`);

test("basis of (up=y, right=x) is the identity", () => {
  const q = basis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));
  assert.ok(Math.abs(Math.abs(q.w) - 1) < 1e-9);
});

test("basis maps x to the right vector and y to the exact up vector", () => {
  const up = new THREE.Vector3(0.2, 1, 0.1).normalize();
  // A right vector that is not quite perpendicular to up gets orthogonalised.
  const right = new THREE.Vector3(1, 0.3, -0.4);
  const q = basis(up, right);
  close(new THREE.Vector3(0, 1, 0).applyQuaternion(q), up);
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  assert.ok(Math.abs(x.dot(up)) < 1e-9);
  assert.ok(x.dot(right) > 0);
});

test("aligning one basis onto another rotates both axes together", () => {
  const curUp = new THREE.Vector3(0, 1, 0),
    curRight = new THREE.Vector3(-1, 0, 0);
  const up = new THREE.Vector3(0, 0.9, 0.44).normalize(),
    right = new THREE.Vector3(0, -0.44, 0.9).normalize().cross(up).normalize();
  const delta = basis(up, right).multiply(basis(curUp, curRight).invert());
  close(curUp.clone().applyQuaternion(delta), up);
  close(curRight.clone().applyQuaternion(delta), right);
});

test("CMU joint table only targets known character joints", () => {
  for (const joint of Object.keys(cmuJoints))
    assert.ok((joints as string[]).includes(joint), joint);
});
