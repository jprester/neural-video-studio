// Offline request descriptions only. No credentials, uploads or network calls.
export const klingModels = {
  'image-to-video': {
    endpoint: 'fal-ai/kling-video/v2.6/pro/image-to-video',
    usdPerSecond: 0.07,
    documentation: 'https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video/api',
    pricing: 'https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video',
  },
  'motion-control': {
    endpoint: 'fal-ai/kling-video/v2.6/standard/motion-control',
    usdPerSecond: 0.07,
    documentation: 'https://fal.ai/models/fal-ai/kling-video/v2.6/standard/motion-control/api',
    pricing: 'https://fal.ai/models/fal-ai/kling-video/v2.6/standard/motion-control',
  },
} as const;
export type TestKind = keyof typeof klingModels;
export const testKinds: TestKind[] = ['image-to-video', 'motion-control'];
export const pricingChecked = '2026-12-06';
export function buildRequest(kind: TestKind, imageUrl: string, videoUrl: string, prompt: string) {
  const model = klingModels[kind];
  return {
    endpoint: model.endpoint,
    input: kind === 'image-to-video'
      ? { prompt, start_image_url: imageUrl, duration: '5' as const, generate_audio: false, enable_safety_checker: true }
      : { prompt, image_url: imageUrl, video_url: videoUrl, character_orientation: 'video' as const, keep_original_sound: false, enable_safety_checker: true },
  };
}
export function estimatedCost(kind: TestKind, seconds = 5) {
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Invalid billable duration');
  return Math.round(klingModels[kind].usdPerSecond * seconds * 10000) / 10000;
}
