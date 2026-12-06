import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 5176 } });
await server.listen();
const executablePath = process.env.CHROMIUM_PATH || (process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage(); const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  // Reproduce a callback timestamp older than performance.now() at effect setup.
  // Keeping the offset on every callback preserves normal playback intervals.
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => request(timestamp => callback(timestamp - 100));
  });
  await page.goto(server.resolvedUrls!.local[0]! + "steptouch.html"); await page.waitForFunction(() => !!window.studio);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('input[type="range"]')!.getAttribute('value')) > 2);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('slider', { name: 'Timeline' }).fill('75');
  assert.match(await page.locator('output').innerText(), /2.50 s.*frame 75/);
  await page.getByRole('slider', { name: 'Timeline' }).fill('148');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => {
    const frame = Number((document.querySelector('input[type="range"]') as HTMLInputElement).value);
    return frame > 0 && frame < 20;
  });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Tempo BPM' }).fill('100');
  await page.getByRole('combobox').selectOption('gentle-orbit');
  const frames = await page.evaluate(() => {
    const options = { width: 640, height: 360, fps: 24, bpm: 100, camera: 'gentle-orbit' as const };
    const a = window.studio!.capture(24, options), b = window.studio!.capture(48, options), c = window.studio!.capture(24, options);
    return { repeat: a === c, moves: a !== b };
  });
  assert.ok(frames.repeat && frames.moves);
  await page.getByRole('button', { name: 'Restart' }).click();
  assert.match(await page.locator('output').innerText(), /frame 0/);
  await page.screenshot({ path: '/tmp/neural-video-studio-preview.png', fullPage: true });
  assert.deepEqual(errors, []); console.log('Preview controls, moving camera, configurable capture and deterministic recapture passed.');
} finally { await browser.close(); await server.close(); }
