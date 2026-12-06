import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, estimatedCost } from '../src/providers/kling';
import { emptyReview, validateReview, decision, metrics } from '../src/experiments/motionTransfer';

test('ordinary image-to-video cannot accidentally claim video conditioning or enable paid audio', () => {
  const { input } = buildRequest('image-to-video', 'https://example.invalid/ref.png', 'https://example.invalid/motion.mp4', 'Step touch');
  assert.equal(input.start_image_url, 'https://example.invalid/ref.png');
  assert.equal(input.duration, '5'); assert.equal(input.generate_audio, false);
  assert.ok(!('video_url' in input)); assert.ok(!('image_url' in input));
  // Neither endpoint offers explicit aspect ratio or skeletal/depth pass inputs.
  assert.ok(!('aspect_ratio' in input)); assert.ok(!('seed' in input));
});
test('motion control uses the same identity plus explicit reference motion', () => {
  const { input } = buildRequest('motion-control', 'https://example.invalid/ref.png', 'https://example.invalid/motion.mp4', 'Step touch');
  assert.equal(input.image_url, 'https://example.invalid/ref.png'); assert.equal(input.video_url, 'https://example.invalid/motion.mp4');
  assert.equal(input.character_orientation, 'video'); assert.equal(input.keep_original_sound, false);
  assert.ok(!('duration' in input)); assert.ok(!('generate_audio' in input));
  assert.equal(estimatedCost('motion-control') + estimatedCost('image-to-video'), 0.7);
  assert.throws(() => estimatedCost('motion-control', Number.NaN));
});
test('a convincing result cannot pass without both takes and complete reviews', () => {
  const review = emptyReview(); assert.equal(decision(review, true), 'pending');
  assert.equal(decision(review, false, true), 'no-go');
  for (const metric of metrics) review.scores[metric] = 4;
  review.usableSeconds = 4;
  assert.equal(decision(review, false), 'pending'); assert.equal(decision(review, true), 'go');
  review.scores.anatomy = 3; assert.equal(decision(review, true), 'no-go');
  review.scores.anatomy = 5; review.failureModes.push('Foot sliding'); assert.equal(decision(review, true), 'no-go');
  review.failureModes = []; review.usableSeconds = 3.9; assert.equal(decision(review, true), 'no-go');
});
test('malformed or incomplete scorecards fail instead of implying a pass', () => {
  assert.throws(() => validateReview({}));
  const bad = emptyReview(); bad.scores.identity = 6; assert.throws(() => validateReview(bad));
  bad.scores.identity = null; bad.usableSeconds = 6; assert.throws(() => validateReview(bad));
  bad.usableSeconds = null; bad.actualCostUsd = -1; assert.throws(() => validateReview(bad));
  assert.deepEqual(validateReview(emptyReview()), emptyReview());
});
