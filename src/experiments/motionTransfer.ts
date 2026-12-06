export const metrics = ['motionTiming', 'identity', 'anatomy', 'cameraAdherence', 'backgroundStability'] as const;
export type Metric = typeof metrics[number];
export interface Review {
  scores: Record<Metric, number | null>;
  usableSeconds: number | null;
  actualCostUsd: number | null;
  failureModes: string[];
  notes: string;
}
export function emptyReview(): Review {
  return { scores: { motionTiming: null, identity: null, anatomy: null, cameraAdherence: null, backgroundStability: null }, usableSeconds: null, actualCostUsd: null, failureModes: [], notes: '' };
}
export function validateReview(value: unknown): Review {
  if (!value || typeof value !== 'object') throw new Error('Review must be an object');
  const r = value as Review;
  if (!r.scores || metrics.some(m => r.scores[m] !== null && (!Number.isInteger(r.scores[m]) || r.scores[m]! < 0 || r.scores[m]! > 5))) throw new Error('Scores must be null (unreviewed) or integers 0–5');
  if (r.usableSeconds !== null && (!Number.isFinite(r.usableSeconds) || r.usableSeconds < 0 || r.usableSeconds > 5)) throw new Error('Usable seconds must be null or 0–5');
  if (r.actualCostUsd !== null && (!Number.isFinite(r.actualCostUsd) || r.actualCostUsd < 0)) throw new Error('Actual cost must be null or nonnegative');
  if (!Array.isArray(r.failureModes) || r.failureModes.some(s => typeof s !== 'string') || typeof r.notes !== 'string') throw new Error('Invalid review notes');
  return r;
}
export function decision(review: Review, hasBothTakes: boolean, motionJobFailed = false): 'pending' | 'go' | 'no-go' {
  validateReview(review);
  if (motionJobFailed) return 'no-go';
  if (!hasBothTakes || metrics.some(m => review.scores[m] === null) || review.usableSeconds === null) return 'pending';
  return metrics.every(m => review.scores[m]! >= 4) && review.usableSeconds >= 4 && review.failureModes.length === 0 ? 'go' : 'no-go';
}
