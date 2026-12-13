'use server';
// The officer makes the advocate's reply link for a case that is awaiting the advocate's answer. The link is returned
// to the page once, as a path (the page adds the site address). The token is never put in a URL, never logged, and
// never stored: only its hash is (lib/advocate-link/link.ts). The database writes the audit row for the insert (0011),
// and the officer is named in it through created_by (0024): the service key has no signed-in user of its own.
// The officer's session reads the case; the service key is used for the one insert, as the suggestion action does.
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import { createRest } from '../../../../../lib/advocate-link/rest';
import { issueLink } from '../../../../../lib/advocate-link/link';
import { base } from '../../../../../lib/officer/paths';

export type ReplyLinkState =
  | { status: 'idle' }
  | { status: 'made'; path: string }
  | { status: 'refused'; code: 'forbidden' | 'no_case' | 'wrong_status' | 'no_advocate' }
  | { status: 'failed' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export async function makeReplyLink(_previous: ReplyLinkState, formData: FormData): Promise<ReplyLinkState> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  // Every way this can fail writes one line starting "reply link failed:", with codes only: never the token, the
  // case id or a key.
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') {
    console.error(`reply link failed: staff ${staff.status}`);
    return { status: 'refused', code: 'forbidden' };
  }
  if (!UUID.test(caseId)) return { status: 'refused', code: 'no_case' };

  const rest = await officerRest();
  const [row] = await rest.select('cases', `select=id,status,advocate_id&id=eq.${caseId}&limit=1`);
  if (!row) return { status: 'refused', code: 'no_case' };
  if (row.status !== 'awaiting_advocate') return { status: 'refused', code: 'wrong_status' };
  if (!row.advocate_id) return { status: 'refused', code: 'no_advocate' };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const secret = process.env.MAGIC_LINK_SECRET ?? '';
  if (!url || !serviceKey || !secret) {
    console.error('reply link failed: not configured');
    return { status: 'failed' };
  }
  try {
    const service = createRest({ url, serviceKey });
    // The officer who asked is recorded on the link (created_by, 0024), and the audit row names them through it.
    const { token } = await issueLink(service, { secret }, { caseId, advocateId: String(row.advocate_id), createdBy: staff.userId });
    return { status: 'made', path: `/respond/${token}` };
  } catch {
    console.error('reply link failed: write');
    return { status: 'failed' };
  }
}
