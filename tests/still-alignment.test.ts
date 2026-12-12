import test from "node:test";
import assert from "node:assert/strict";
import { alignStill, type Actor } from "../src/evaluation/stillAlignment";
import {
  essential,
  type Landmark,
  type JointSample,
} from "../src/evaluation/types";

function person(x: number): Actor {
  const joint: JointSample = { world: [0, 0, 0], image: [x, 0.5, 0] };
  return {
    id: String(x),
    joints: Object.fromEntries([...essential, "hips"].map((k) => [k, joint])),
  };
}
function detection(x: number): Landmark[] {
  return Array.from({ length: 33 }, () => ({
    x,
    y: 0.5,
    z: 0,
    presence: 1,
    visibility: 1,
  }));
}
const layout = {
  width: 1280,
  height: 704,
  references: [person(0.25), person(0.7)],
};
test("compare matching people in screen order and keep absolute displacement", () => {
  assert.equal(
    alignStill(layout, [detection(0.7), detection(0.25)]).status,
    "PASS",
  );
  assert.equal(
    alignStill(layout, [detection(0.7), detection(0.29)]).status,
    "FAIL",
  );
  const bad = detection(0.25);
  bad[15]!.x += 0.1;
  assert.equal(alignStill(layout, [bad, detection(0.7)]).status, "FAIL");
});
test("missing, uncertain and cropped people require manual review", () => {
  assert.equal(alignStill(layout, [detection(0.25)]).status, "REVIEW");
  const uncertain = detection(0.25);
  for (const p of uncertain) p.visibility = 0.1;
  assert.equal(
    alignStill(layout, [uncertain, detection(0.7)]).status,
    "REVIEW",
  );
  const crop = { ...layout, references: [person(1.02)] };
  assert.equal(alignStill(crop, [detection(1.02)]).status, "REVIEW");
});
