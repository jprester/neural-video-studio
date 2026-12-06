import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, writeFile, mkdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { emptyReview, metrics } from '../src/experiments/motionTransfer';
const root = await mkdtemp(path.join(tmpdir(), 'nvs-experiment-fixture-'));
// Colored test fixtures exercise file/encoding paths; these are not neural results.
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(root, 'fixture.mp4')]);
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=gray:size=640x360', '-frames:v', '1', path.join(root, 'fixture.png')]);
function cli(args: string[], success = true) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/motion-transfer.ts', ...args], { encoding: 'utf8' });
  assert.equal(result.status === 0, success, result.stdout + result.stderr);
  return result.stdout;
}
cli(['prepare', '--video', path.join(root, 'fixture.mp4'), '--image', path.join(root, 'fixture.png'), '--crop', '0,0,320,360', '--provenance', 'Synthetic integration fixture, not a performer or neural output', '--output', root]);
const experiment = path.join(root, (await readdir(root)).find(name => name.startsWith('motion-transfer-'))!);
const plan = JSON.parse(await readFile(path.join(experiment, 'plan.json'), 'utf8'));
assert.equal(plan.status, 'prepared-not-submitted'); assert.equal(plan.estimates.actualSpendUsd, 0); assert.equal(plan.estimates.totalUsd, 0.7);
assert.match(cli(['report', '--experiment', experiment]), /pending/);
cli(['import', '--experiment', experiment, '--kind', 'image-to-video', '--take', path.join(root, 'fixture.mp4')]);
await mkdir(path.join(experiment, 'jobs'));
await writeFile(path.join(experiment, 'jobs/motion-control.json'), JSON.stringify({ status: 'failed', error: 'Synthetic detector failure' }));
assert.match(cli(['report', '--experiment', experiment]), /decision: no-go/);
await unlink(path.join(experiment, 'jobs/motion-control.json'));
cli(['import', '--experiment', experiment, '--kind', 'motion-control', '--take', path.join(root, 'fixture.mp4')]);
cli(['import', '--experiment', experiment, '--kind', 'motion-control', '--take', path.join(root, 'fixture.mp4')], false);
const raw = path.join(experiment, 'takes/motion-control/raw.mp4');
assert.deepEqual(await readFile(raw), await readFile(path.join(root, 'fixture.mp4')));
assert.match(cli(['report', '--experiment', experiment]), /pending/);
const files = await readdir(experiment); assert.ok(files.some(name => name.startsWith('comparison-') && name.endsWith('.mp4')));
const reviewed = emptyReview(); for (const metric of metrics) reviewed.scores[metric] = 4; reviewed.usableSeconds = 4;
await writeFile(path.join(experiment, 'scorecard.json'), JSON.stringify({ 'image-to-video': reviewed, 'motion-control': reviewed }));
assert.match(cli(['report', '--experiment', experiment]), /decision: go/);
const bytes = await readFile(raw); await writeFile(raw, Buffer.concat([bytes, Buffer.from('tampered')]));
cli(['report', '--experiment', experiment], false);
console.log(`Offline prepare/import/report, untouched raw bytes, duplicate prevention, partial comparison, failure/pending/go gate, and tamper checks passed.\nSynthetic fixture only: ${root}`);
