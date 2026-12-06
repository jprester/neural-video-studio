import { mkdir, readFile, copyFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildRequest, estimatedCost, klingModels, pricingChecked, testKinds, type TestKind } from '../src/providers/kling';
import { emptyReview, validateReview, decision, type Review } from '../src/experiments/motionTransfer';
import { probe, hash, writeJson, ffmpeg } from './lib/media';

const command = process.argv[2];
const allowed = new Set(['--video', '--image', '--crop', '--provenance', '--output', '--experiment', '--kind', '--take', '--request-id']);
const args = new Map<string, string>();
for (let i = 3; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!, value = process.argv[i + 1];
  if (!allowed.has(flag) || !value || value.startsWith('--') || args.has(flag)) throw new Error(`Invalid argument: ${flag}`);
  args.set(flag, value);
}
function required(flag: string) { const value = args.get(flag); if (!value) throw new Error(`Required: ${flag}`); return value; }
async function exists(file: string) { try { await access(file); return true; } catch { return false; } }
function outsideRepo(dir: string) { const rel = path.relative(process.cwd(), path.resolve(dir)); if (rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))) throw new Error('Store experiment media outside the repository'); }
async function json<T>(file: string): Promise<T> { return JSON.parse(await readFile(file, 'utf8')) as T; }
interface Plan {
  schemaVersion: 1;
  status: string;
  createdAt: string;
  inputs: { image: { source: string; originalSha256: string; preparedSha256: string; provenance: string; crop: number[] | null }; video: { source: string; sha256: string; info: ReturnType<typeof probe> } };
  estimates: { checked: string; totalUsd: number; perTakeUsd: Record<TestKind, number>; actualSpendUsd: number; authorization: string };
  prompt: string;
  requests: Record<TestKind, ReturnType<typeof buildRequest>>;
}
const manualGuide = `# Manual comparison — no generation has been submitted\n\nReview plan.json and the input image/video before spending. Request explicit budget approval for BOTH takes. This pack does not upload files, read API keys or call paid APIs.\n\nAfter approval: open each endpoint's playground linked in plan.json, upload inputs/reference.png as the image for BOTH tests, and copy the corresponding parameters from requests/. Upload inputs/proxy.mp4 only for motion-control. The .invalid URLs are placeholders; replace them with uploaded file URLs if using the API manually. Keep audio off. Record each request ID and raw parameters/result metadata from the provider. Download the original takes without trimming or transcoding.\n\nImport a take with:\n\nyarn experiment import --experiment /absolute/experiment/path --kind image-to-video --take /absolute/raw.mp4 --request-id PROVIDER_ID\n\nRepeat with --kind motion-control. If no request ID is available, omit the flag; the record will say unknown. Put any exported provider response next to the take's metadata.json. Imports preserve raw bytes, SHA-256 and ffprobe metadata, and refuse to overwrite an existing take. Make a new experiment to retry.\n\nyarn experiment report --experiment /absolute/experiment/path\n\nThe comparison panels are LEFT: proxy; CENTER: ordinary image-to-video; RIGHT: motion control. The raw takes remain untouched; only this inspection copy is scaled/letterboxed, resampled to 30 FPS and limited to at most five seconds. It stops at the shortest take. Inspect raw durations separately; do not score unproduced seconds.\n\nEdit scorecard.json after watching the raw and comparison videos. Scores: 0 unusable, 1 poor, 2 weak, 3 mixed, 4 good, 5 excellent. Compare timing to the proxy; identity to the original sheet; anatomy including feet/hands; camera to the fixed proxy view; and background stability within each take. Record usable seconds, actual billed cost if known, specific failure modes and notes. Re-run report to record the decision.\n\nThe gate requires BOTH reviewed takes and motion-control scores >=4 in all five metrics, >=4 usable seconds and no unresolved failure modes. Missing scores never count as zero or a pass. Cost estimates are not actual billing. A go is a candidate for user review, not automatic approval to build M3.\n`;

if (command === 'prepare') {
  const video = path.resolve(required('--video')), image = path.resolve(required('--image'));
  const provenance = required('--provenance');
  const videoInfo = probe(video), imageInfo = probe(image);
  if (videoInfo.durationSeconds === null || Math.abs(videoInfo.durationSeconds - 5) > 0.05 || videoInfo.width * 9 !== videoInfo.height * 16) throw new Error('M2 requires a five-second 16:9 proxy clip');
  const crop = args.has('--crop') ? required('--crop').split(',').map(Number) : null;
  if (crop && (crop.length !== 4 || crop.some(n => !Number.isInteger(n) || n < 0) || crop[2]! <= 0 || crop[3]! <= 0 || crop[0]! + crop[2]! > imageInfo.width || crop[1]! + crop[3]! > imageInfo.height)) throw new Error('Crop must be x,y,width,height inside the image');
  const root = path.resolve(args.get('--output') || process.env.OUTPUT_ROOT || '../../videos/neural-video-studio'); outsideRepo(root);
  const dir = path.join(root, `motion-transfer-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`);
  await mkdir(path.join(dir, 'inputs'), { recursive: true }); await mkdir(path.join(dir, 'requests'));
  const original = path.join(dir, 'inputs', `reference-original${path.extname(image)}`);
  await copyFile(image, original, constants.COPYFILE_EXCL); await copyFile(video, path.join(dir, 'inputs/proxy.mp4'), constants.COPYFILE_EXCL);
  const proxyManifest = path.join(path.dirname(video), 'manifest.json');
  if (await exists(proxyManifest)) await copyFile(proxyManifest, path.join(dir, 'inputs/proxy-manifest.json'), constants.COPYFILE_EXCL);
  const filter = [...(crop ? [`crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}`] : []), 'scale=1280:720:force_original_aspect_ratio=decrease', 'pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x9b8272', 'setsar=1'].join(',');
  ffmpeg(['-i', original, '-vf', filter, '-frames:v', '1', path.join(dir, 'inputs/reference.png')]);
  ffmpeg(['-i', path.join(dir, 'inputs/proxy.mp4'), '-vf', 'fps=2,scale=384:216,tile=5x2', '-frames:v', '1', path.join(dir, 'proxy-contact.png')]);
  const prompt = 'One fictional adult performer performs an original eight-beat lateral step-touch at 126 BPM: step right, touch left, step left, touch right, repeat. Small opposing arm swings. Natural weight shifts, grounded support foot. Fixed frontal wide camera, full body and feet visible throughout. Preserve the reference identity, outfit and background, one continuous shot, no cuts, no extra people, no text.';
  const requests = Object.fromEntries(testKinds.map(kind => [kind, buildRequest(kind, 'https://replace.invalid/reference.png', 'https://replace.invalid/proxy.mp4', prompt)])) as Plan['requests'];
  const plan: Plan = { schemaVersion: 1, status: 'prepared-not-submitted', createdAt: new Date().toISOString(), inputs: { image: { source: image, originalSha256: await hash(original), preparedSha256: await hash(path.join(dir, 'inputs/reference.png')), provenance, crop }, video: { source: video, sha256: await hash(video), info: videoInfo } }, estimates: { checked: pricingChecked, totalUsd: estimatedCost('image-to-video') + estimatedCost('motion-control'), perTakeUsd: { 'image-to-video': estimatedCost('image-to-video'), 'motion-control': estimatedCost('motion-control') }, actualSpendUsd: 0, authorization: 'No paid generation authorized or submitted by this tool' }, prompt, requests };
  await writeJson(path.join(dir, 'plan.json'), { ...plan, models: klingModels });
  for (const kind of testKinds) await writeJson(path.join(dir, 'requests', `${kind}.json`), requests[kind]);
  await writeJson(path.join(dir, 'scorecard.json'), { 'image-to-video': emptyReview(), 'motion-control': emptyReview() });
  await import('node:fs/promises').then(fs => fs.writeFile(path.join(dir, 'MANUAL.md'), manualGuide));
  console.log(`Prepared without network access or spending ($0). Estimated pair: $${plan.estimates.totalUsd.toFixed(2)}.\n${dir}`);
} else if (command === 'import') {
  const dir = path.resolve(required('--experiment')); outsideRepo(dir); await json<Plan>(path.join(dir, 'plan.json'));
  const kind = required('--kind') as TestKind; if (!testKinds.includes(kind)) throw new Error('Unknown test kind');
  const source = path.resolve(required('--take')), info = probe(source);
  if (info.durationSeconds === null || info.durationSeconds <= 0) throw new Error('Take must be a video');
  const dest = path.join(dir, 'takes', kind); await mkdir(path.join(dir, 'takes'), { recursive: true });
  await mkdir(dest); // Exclusive directory creation prevents accidental replacement.
  const file = `raw${path.extname(source) || '.mp4'}`;
  await copyFile(source, path.join(dest, file), constants.COPYFILE_EXCL);
  await writeJson(path.join(dest, 'metadata.json'), { importedAt: new Date().toISOString(), source, file, sha256: await hash(path.join(dest, file)), info, requestId: args.get('--request-id') || null, requestIdStatus: args.has('--request-id') ? 'user-supplied' : 'unknown', generatedByThisTool: false });
  console.log(`Preserved ${kind}: ${dest}. No generation submitted.`);
} else if (command === 'report') {
  const dir = path.resolve(required('--experiment')); outsideRepo(dir); const plan = await json<Plan>(path.join(dir, 'plan.json'));
  const scorecard = await json<Record<TestKind, Review>>(path.join(dir, 'scorecard.json'));
  const takes: Partial<Record<TestKind, { file: string; sha256: string; info: ReturnType<typeof probe> }>> = {};
  for (const kind of testKinds) {
    validateReview(scorecard[kind]);
    const meta = path.join(dir, 'takes', kind, 'metadata.json');
    if (await exists(meta)) { const take = await json<NonNullable<typeof takes[TestKind]>>(meta); const file = path.join(dir, 'takes', kind, take.file); if (await hash(file) !== take.sha256) throw new Error(`Raw take changed: ${kind}`); if (scorecard[kind].usableSeconds !== null && scorecard[kind].usableSeconds! > Math.min(5, take.info.durationSeconds!)) throw new Error(`Usable seconds exceed raw take duration: ${kind}`); takes[kind] = take; }
  }
  const complete = testKinds.every(kind => !!takes[kind]);
  const available = testKinds.filter(kind => !!takes[kind]);
  const motionJobFile = path.join(dir, 'jobs/motion-control.json');
  const motionFailure = await exists(motionJobFile) ? await json<{ status: string; error?: unknown }>(motionJobFile) : null;
  const motionFailed = motionFailure?.status === 'failed';
  let comparison: string | null = null;
  if (available.length) {
    if (await hash(path.join(dir, 'inputs/proxy.mp4')) !== plan.inputs.video.sha256) throw new Error('Proxy clip changed');
    const timestamp = `${Date.now()}-${randomUUID().slice(0, 8)}`; comparison = `comparison-${timestamp}.mp4`;
    const panels = available.length + 1;
    const filters = Array.from({ length: panels }, (_, i) => `[${i}:v]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,setpts=PTS-STARTPTS[p${i}]`);
    filters.push(Array.from({ length: panels }, (_, i) => `[p${i}]`).join('') + `hstack=inputs=${panels}:shortest=1[out]`);
    ffmpeg(['-i', path.join(dir, 'inputs/proxy.mp4'), ...available.flatMap(kind => ['-i', path.join(dir, 'takes', kind, takes[kind]!.file)]), '-filter_complex', filters.join(';'), '-map', '[out]', '-t', '5', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, comparison)]);
  }
  const bothReviewed = complete && testKinds.every(kind => Object.values(scorecard[kind].scores).every(v => v !== null) && scorecard[kind].usableSeconds !== null);
  const gate = decision(scorecard['motion-control'], bothReviewed, motionFailed);
  await writeJson(path.join(dir, `review-${Date.now()}.json`), { status: gate, comparison, panelOrder: ['proxy', ...available], scorecard, takes, motionFailure: motionFailed ? motionFailure : null, estimateUsd: plan.estimates.totalUsd, actualCostsKnown: testKinds.every(k => scorecard[k].actualCostUsd !== null), notes: motionFailed ? 'Motion-control job failed. Comparison contains only available takes; no successful motion transfer claimed.' : complete ? 'Watch raw takes and edit scorecard.json; no automatic visual scores.' : 'Awaiting both real generated takes. No neural validation claimed.' });
  console.log(`M2 decision: ${gate}. ${comparison ? `Comparison: ${path.join(dir, comparison)}` : 'Both raw takes are required for comparison.'}`);
} else {
  console.log('Offline M2 workflow: prepare --video PATH --image PATH --provenance TEXT [--crop x,y,width,height] [--output DIRECTORY]\nimport --experiment DIR --kind image-to-video|motion-control --take PATH [--request-id ID]\nreport --experiment DIR\nNo command uploads inputs or submits paid generations.');
  if (command && command !== 'help') process.exitCode = 1;
}
