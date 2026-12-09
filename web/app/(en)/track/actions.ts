'use server';
// The tracker's check. It runs on the server, so the PIN never reaches a URL, a log or the browser's history.
// The answer is returned to the form (no redirect), and it carries the status words and the next step only.
import { checkTrackingPinRpc, getCaseRpc, serviceEnv } from '../../../lib/channels/db';
import { t, type MessageKey } from '../../../lib/i18n';
import { trackCase } from '../../../lib/track/track';
import { trackerLimiter } from '../../../lib/track/limiter';

export type TrackState =
  | { state: 'idle' }
  | { state: 'found'; status: string; next: string }
  | { state: 'refused' }
  | { state: 'unavailable' };

export async function checkCase(_previous: TrackState, formData: FormData): Promise<TrackState> {
  const ref = formData.get('ref');
  const pin = formData.get('pin');
  let env;
  try {
    env = serviceEnv();
  } catch {
    return { state: 'unavailable' };
  }
  const result = await trackCase(typeof ref === 'string' ? ref : '', typeof pin === 'string' ? pin : '', {
    checkPin: checkTrackingPinRpc(env),
    getCase: getCaseRpc(env),
    limiter: trackerLimiter,
  });
  if (result.state === 'refused') return { state: 'refused' };
  if (result.state === 'unavailable') return { state: 'unavailable' };
  // The words come in the case's own language, as the complainant chose it when saving.
  return {
    state: 'found',
    status: t(result.language, result.statusKey as MessageKey),
    next: t(result.language, result.nextKey as MessageKey),
  };
}
