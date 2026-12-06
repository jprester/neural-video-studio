import { createFalClient } from '@fal-ai/client';

// Node-only. Keep this module out of the frontend import graph.
// The SDK's queue overrides its retry setting and can replay on a backup host;
// guard the actual transport, including redirects, for chargeable submissions.
export function singleSubmissionFetch(transport: typeof fetch = fetch): typeof fetch {
  let submitted = false;
  return async (input, init) => {
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      if (submitted) throw new Error('Automatic resubmission blocked');
      submitted = true;
    }
    return transport(input, { ...init, redirect: 'error' });
  };
}
export function falClient(submission = false) {
  if (!process.env.FAL_KEY) throw new Error('Set FAL_KEY or pass --env-file to the Node CLI');
  return createFalClient({ credentials: process.env.FAL_KEY, retry: { maxRetries: 0 }, ...(submission ? { fetch: singleSubmissionFetch() } : {}) });
}
