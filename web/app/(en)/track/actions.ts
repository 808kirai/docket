'use server';
// The tracker's check. It runs on the server, so the PIN never reaches a URL, a log or the browser's history.
// The answer is returned to the form (no redirect), and it carries the status words and the next step only.
// Two limits: the in-memory one (lib/track/limiter.ts) is a fast first check in this server process, and the shared
// one (lib/rate-limit/shared.ts) counts every instance's tries in the database, per reference and per IP address.
// When the shared one refuses, the answer is 'limited'; it fails open if the database cannot be asked.
import { headers } from 'next/headers';
import { checkTrackingPinRpc, getCaseRpc, serviceEnv } from '../../../lib/channels/db';
import { t, type MessageKey } from '../../../lib/i18n';
import { allowRequest, clientIp, NO_IP } from '../../../lib/rate-limit/shared';
import { refLimitValue, trackCase, trackingKey } from '../../../lib/track/track';
import { trackerLimiter } from '../../../lib/track/limiter';

export type TrackState =
  | { state: 'idle' }
  | { state: 'found'; status: string; next: string }
  | { state: 'refused' }
  | { state: 'limited' }
  | { state: 'unavailable' };

/** The caller's address, or NO_IP outside a request (headers() then throws). */
async function requestIp(): Promise<string> {
  try {
    return clientIp(await headers());
  } catch {
    return NO_IP;
  }
}

export async function checkCase(_previous: TrackState, formData: FormData): Promise<TrackState> {
  const ref = formData.get('ref');
  const pin = formData.get('pin');
  let env;
  try {
    env = serviceEnv();
  } catch {
    return { state: 'unavailable' };
  }
  const rawRef = typeof ref === 'string' ? ref : '';
  const refValue = refLimitValue(rawRef);
  // A case already locked in this process is refused by trackCase without asking the database here.
  if (!trackerLimiter.isLocked([trackingKey(refValue)])) {
    const allowed = await allowRequest([
      { kind: 'track_ref', value: refValue },
      { kind: 'track_ip', value: await requestIp() },
    ]);
    if (!allowed) return { state: 'limited' };
  }
  const result = await trackCase(rawRef, typeof pin === 'string' ? pin : '', {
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
