import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { production } from '../src/engine/production';
import { frameCount } from '../src/timeline/time';
import type { CaptureOptions } from '../src/ui/StepTouchApp';
function arg(name: string, fallback: string) { const i = process.argv.indexOf(`--${name}`); if (i < 0) return fallback; if (!process.argv[i + 1] || process.argv[i + 1]!.startsWith('--')) throw new Error(`Missing --${name} value`); return process.argv[i + 1]!; }
const fps = Number(arg('fps', String(production.fps))), duration = Number(arg('duration', String(production.durationSeconds)));
const options: CaptureOptions = { width: Number(arg('width', String(production.resolution[0]))), height: Number(arg('height', String(production.resolution[1]))), fps, bpm: Number(arg('bpm', String(production.bpm))), camera: arg('camera', production.camera) as CaptureOptions['camera'] };
const count = frameCount(duration, fps);
if (![options.width, options.height].every(n => Number.isInteger(n) && n > 0 && n % 2 === 0) || !Number.isFinite(options.bpm) || options.bpm <= 0 || !['wide-front', 'gentle-orbit'].includes(options.camera)) throw new Error('Invalid capture settings (H.264 dimensions must be positive even integers)');
const root = path.resolve(arg('output', process.env.OUTPUT_ROOT || '../../videos/neural-video-studio'));
const dir = path.join(root, `reference-${new Date().toISOString().replace(/[:.]/g, '-')}`);
await mkdir(path.join(dir, 'frames'), { recursive: true });
const server = await createServer({ server: { port: 5174, strictPort: false, host: '127.0.0.1' } });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await server.listen();
  const chrome = process.env.CHROMIUM_PATH || (process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
  browser = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', e => { console.error(e); });
  await page.goto(server.resolvedUrls!.local[0]! + "steptouch.html"); await page.waitForFunction(() => !!window.studio);
  const capture = (frame: number) => page.evaluate(({ frame, options }) => window.studio!.capture(frame, options), { frame, options });
  const hashes: Record<number, string> = {};
  for (let frame = 0; frame < count; frame++) {
    const data = await capture(frame); const png = Buffer.from(data.split(',')[1]!, 'base64');
    if (frame === 0 || frame === Math.floor(count / 2) || frame === count - 1) hashes[frame] = createHash('sha256').update(png).digest('hex');
    await writeFile(path.join(dir, 'frames', `${String(frame).padStart(6, '0')}.png`), png);
    if (frame % 30 === 0) console.log(`Captured ${frame + 1}/${count}`);
  }
  for (const [frame, hash] of Object.entries(hashes).reverse()) { const data = await capture(Number(frame)); if (createHash('sha256').update(Buffer.from(data.split(',')[1]!, 'base64')).digest('hex') !== hash) throw new Error(`Non-deterministic frame ${frame}`); }
  await page.screenshot({ path: path.join(dir, 'preview.png'), fullPage: true });
  const video = path.join(dir, 'reference.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-framerate', String(fps), '-start_number', '0', '-i', path.join(dir, 'frames', '%06d.png'), '-frames:v', String(count), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video], { stdio: 'inherit' });
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', video], { encoding: 'utf8' })) as { streams: Array<{width: number; height: number; nb_read_frames: string; pix_fmt: string; codec_name: string; r_frame_rate: string}>; format: { duration: string } };
  const stream = probe.streams[0]!;
  if (Number(stream.nb_read_frames) !== count || Math.abs(Number(probe.format.duration) - duration) > 0.001 || stream.width !== options.width || stream.height !== options.height || stream.pix_fmt !== 'yuv420p' || stream.codec_name !== 'h264' || stream.r_frame_rate !== `${fps}/1`) throw new Error('Encoded video failed verification');
  await writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ production, options, duration, frameRange: [0, count - 1], count, hashes, deterministicRecapture: true, probe }, null, 2));
  console.log(`Verified ${count} frames, ${duration}s: ${video}`);
} finally { await browser?.close(); await server.close(); }
