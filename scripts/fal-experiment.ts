import { mkdir, readFile, writeFile, rename, access } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { falClient } from '../src/providers/fal.server';
import { buildRequest, estimatedCost, klingModels, pricingChecked, testKinds, type TestKind } from '../src/providers/kling';
import { hash, probe } from './lib/media';

const command = process.argv[2];
const flags = new Map<string, string>();
for (let i = 3; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!, value = process.argv[i + 1];
  if (!['--experiment', '--approval', '--env-file'].includes(flag) || !value || value.startsWith('--') || flags.has(flag)) throw new Error(`Invalid argument: ${flag}`);
  flags.set(flag, value);
}
if (flags.has('--env-file')) process.loadEnvFile(path.resolve(flags.get('--env-file')!));
const dir = path.resolve(flags.get('--experiment') || '');
if (!flags.has('--experiment')) throw new Error('Required: --experiment');
const relative = path.relative(process.cwd(), dir);
if (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) throw new Error('Experiment media must be outside the repository');
async function json<T>(file: string): Promise<T> { return JSON.parse(await readFile(file, 'utf8')) as T; }
async function exists(file: string) { try { await access(file); return true; } catch { return false; } }
async function save(file: string, value: unknown) { const temp = `${file}.${randomUUID()}.tmp`; await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); await rename(temp, file); }
interface Plan {
  prompt: string;
  estimates: { checked: string; totalUsd: number };
  inputs: { image: { preparedSha256: string }; video: { sha256: string; info: { durationSeconds: number } } };
  requests: Record<TestKind, ReturnType<typeof buildRequest>>;
}
interface Approval { approved: true; planSha256: string; budgetUsd: number; takes: number; retries: number; approvedBy: string }
interface Job { kind: TestKind; endpoint: string; status: string; requestId: string | null; estimatedCostUsd: number; actualCostUsd: number | null; input: ReturnType<typeof buildRequest>['input']; response?: unknown; error?: unknown }
const planFile = path.join(dir, 'plan.json'), plan = await json<Plan>(planFile);
const jobsDir = path.join(dir, 'jobs');
const planHash = createHash('sha256').update(await readFile(planFile)).digest('hex');

if (command === 'submit') {
  const approvalPath = flags.get('--approval'); if (!approvalPath) throw new Error('Required: --approval (explicit user authorization for this plan)');
  const approval = await json<Approval>(path.resolve(approvalPath));
  if (approval.approved !== true || approval.planSha256 !== planHash || !Number.isFinite(approval.budgetUsd) || approval.budgetUsd <= 0 || approval.budgetUsd > 1 || approval.takes !== 2 || approval.retries !== 0 || !approval.approvedBy) throw new Error('Approval must match this plan, <=$1, two takes and zero retries');
  if (plan.estimates.checked !== pricingChecked || Math.abs(Date.now() - Date.parse(`${pricingChecked}T00:00:00Z`)) > 86400000 * 2) throw new Error('Recheck pricing before submission');
  const total = testKinds.reduce((sum, kind) => sum + estimatedCost(kind), 0);
  if (plan.estimates.totalUsd !== total || total > approval.budgetUsd) throw new Error('Pair exceeds approved budget or estimate changed');
  const image = path.join(dir, 'inputs/reference.png'), video = path.join(dir, 'inputs/proxy.mp4');
  if (await hash(image) !== plan.inputs.image.preparedSha256 || await hash(video) !== plan.inputs.video.sha256) throw new Error('An approved input changed');
  const info = probe(video); if (info.durationSeconds !== 5) throw new Error('Approved proxy must be exactly five seconds');
  for (const kind of testKinds) {
    const expected = buildRequest(kind, 'https://replace.invalid/reference.png', 'https://replace.invalid/proxy.mp4', plan.prompt);
    if (JSON.stringify(plan.requests[kind]) !== JSON.stringify(expected)) throw new Error(`Approved request differs from the checked schema: ${kind}`);
    if (await exists(path.join(dir, 'takes', kind))) throw new Error('An existing take prevents submission');
  }
  const client = falClient();
  // An exclusive persistent directory consumes this submission opportunity.
  // Never remove it automatically, even if a process crashes before a response.
  await mkdir(jobsDir);
  await save(path.join(jobsDir, 'authorization.json'), { ...approval, authorizedAt: new Date().toISOString(), estimatedPairUsd: total, actualCostUsd: null, automaticRetries: 0 });
  const imageUrl = await client.storage.upload(new File([new Uint8Array(await readFile(image))], 'reference.png', { type: 'image/png' }));
  const videoUrl = await client.storage.upload(new File([new Uint8Array(await readFile(video))], 'proxy.mp4', { type: 'video/mp4' }));
  await save(path.join(jobsDir, 'uploaded-inputs.json'), { imageUrl, videoUrl, planSha256: planHash });
  for (const kind of testKinds) {
    const request = buildRequest(kind, imageUrl, videoUrl, plan.prompt);
    const record: Job = { kind, endpoint: request.endpoint, status: 'submission-uncertain', requestId: null, estimatedCostUsd: estimatedCost(kind), actualCostUsd: null, input: request.input };
    const file = path.join(jobsDir, `${kind}.json`);
    await save(file, record); // Reserve and record BEFORE the chargeable POST.
    try {
      const response = await falClient(true).queue.submit(request.endpoint, { input: request.input });
      record.requestId = response.request_id; record.response = response; record.status = 'queued'; await save(file, record);
      console.log(`${kind}: queued ${record.requestId}; estimated $${record.estimatedCostUsd.toFixed(2)}`);
    } catch (error) {
      record.error = safeError(error); await save(file, record);
      throw new Error(`Submission uncertain for ${kind}. No retry. Reconcile ${file} with the Fal queue.`);
    }
  }
} else if (command === 'collect') {
  const client = falClient();
  for (const kind of testKinds) {
    const file = path.join(jobsDir, `${kind}.json`); if (!await exists(file)) continue;
    const job = await json<Job>(file);
    if (job.endpoint !== klingModels[kind].endpoint || !job.requestId) { console.log(`${kind}: missing verified request ID; no resubmission`); continue; }
    if (job.status === 'downloaded' || job.status === 'failed') { console.log(`${kind}: ${job.status}`); continue; }
    const status = await client.queue.status(job.endpoint, { requestId: job.requestId, logs: false });
    await save(path.join(jobsDir, `${kind}-status.json`), status);
    console.log(`${kind}: ${status.status}`);
    if (status.status !== 'COMPLETED') continue;
    let result;
    try { result = await client.queue.result(job.endpoint, { requestId: job.requestId }); }
    catch (error) {
      const failure = safeError(error);
      // A transport/temporary result-read failure is not a failed generation.
      if (failure.status === null || failure.status === 429 || failure.status >= 500) {
        await save(path.join(jobsDir, `${kind}-collection-error.json`), failure);
        throw new Error(`Result retrieval interrupted for ${kind}; collect can resume without generation`);
      }
      job.status = 'failed'; job.error = failure; await save(file, job); console.log(`${kind}: provider error saved; no retry`); continue;
    }
    await save(path.join(jobsDir, `${kind}-result.json`), result);
    const data = result.data as { video?: { url?: string } };
    if (!data.video?.url || new URL(data.video.url).protocol !== 'https:') throw new Error('Missing HTTPS video result');
    const takeDir = path.join(dir, 'takes', kind); await mkdir(takeDir, { recursive: true });
    const raw = path.join(takeDir, 'raw.mp4');
    if (!await exists(raw)) {
      const response = await fetch(data.video.url); if (!response.ok) throw new Error(`Result download HTTP ${response.status}; collect can resume without generation`);
      const part = `${raw}.${randomUUID()}.part`; await writeFile(part, Buffer.from(await response.arrayBuffer()), { flag: 'wx' }); await rename(part, raw);
    }
    const info = probe(raw);
    await save(path.join(takeDir, 'metadata.json'), { importedAt: new Date().toISOString(), source: data.video.url, file: 'raw.mp4', sha256: await hash(raw), info, requestId: job.requestId, requestIdStatus: 'provider-supplied', generatedByThisTool: true, estimatedCostUsd: job.estimatedCostUsd, actualCostUsd: null });
    job.status = 'downloaded'; await save(file, job); console.log(`${kind}: preserved ${info.durationSeconds}s at ${info.width}x${info.height}`);
  }
} else throw new Error('Use submit --experiment DIR --approval FILE [--env-file FILE], or collect --experiment DIR [--env-file FILE]');

function safeError(error: unknown) {
  const e = error as { status?: number; body?: unknown };
  // Do not serialize request objects or headers that could contain credentials.
  return { status: e.status ?? null, body: e.body ?? null };
}
