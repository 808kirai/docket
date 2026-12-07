// The officer's page paths, in English and Kiswahili. Shared by the pages and the actions.
import type { Lang } from '../i18n';

export function base(lang: Lang): string {
  return lang === 'sw' ? '/sw/staff' : '/staff';
}
