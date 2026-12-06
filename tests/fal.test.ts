import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFalClient } from '@fal-ai/client';
import { singleSubmissionFetch } from '../src/providers/fal.server';
test('one chargeable transport call even if SDK attempts retries or a backup domain', async () => {
  let calls = 0;
  const transport: typeof fetch = async (_url, init) => { calls++; assert.equal(init?.redirect, 'error'); return new Response(JSON.stringify({ detail: 'Synthetic 500' }), { status: 500, headers: { 'Content-Type': 'application/json' } }); };
  const client = createFalClient({ credentials: 'synthetic-not-a-real-key', fetch: singleSubmissionFetch(transport), retry: { maxRetries: 0 } });
  await assert.rejects(client.queue.submit('fal-ai/kling-video/v2.6/pro/image-to-video', { input: { prompt: 'test', start_image_url: 'https://example.invalid/ref.png', duration: '5', generate_audio: false } }));
  assert.equal(calls, 1);
});
test('uncertain network failure cannot be replayed', async () => {
  let calls = 0;
  const guarded = singleSubmissionFetch(async () => { calls++; throw new TypeError('Synthetic network failure'); });
  await assert.rejects(guarded('https://queue.fal.run/example', { method: 'POST' }));
  await assert.rejects(guarded('https://queue.fal.run/example', { method: 'POST' }), /resubmission blocked/);
  assert.equal(calls, 1);
});
