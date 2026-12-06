import { test } from "node:test";
import assert from "node:assert/strict";
import {
  localImageArgs,
  type LocalImageRequest,
} from "../src/providers/localImage.server";
const fixture = (): LocalImageRequest => ({
  prompt: "studio image",
  inputImage: "/tmp/input.png",
  outputImage: "/tmp/candidate.png",
  strength: 0.75,
  seed: 61124,
  width: 1280,
  height: 720,
});
test("local image request has one explicit init image and preserves its prompt as one argument", () => {
  const request = fixture();
  request.prompt = "literal `text` $(not a shell command)";
  const args = localImageArgs(request);
  assert.equal(args[0], request.prompt);
  assert.equal(args.filter((x) => x === "--image").length, 1);
  assert.equal(args[args.indexOf("--image") + 1], request.inputImage);
  assert.ok(args.includes("--make-conf"));
});
test("invalid local image paths, strength or dimensions fail before generation", () => {
  assert.throws(
    () => localImageArgs({ ...fixture(), outputImage: "/tmp/input.png" }),
    /distinct/,
  );
  assert.throws(
    () => localImageArgs({ ...fixture(), inputImage: "relative.png" }),
    /absolute/,
  );
  assert.throws(
    () => localImageArgs({ ...fixture(), strength: NaN }),
    /strength/,
  );
  assert.throws(
    () => localImageArgs({ ...fixture(), strength: 1.5 }),
    /strength/,
  );
  assert.throws(
    () => localImageArgs({ ...fixture(), width: 1279 }),
    /multiples/,
  );
});
