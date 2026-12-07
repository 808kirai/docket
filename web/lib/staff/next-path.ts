// After sign-in the user goes back to where they were. Only a path on this site, under a staff page,
// is accepted. Anything else (an absolute URL, a protocol-relative "//host", a backslash trick, an
// encoded scheme, a dot segment, a path outside the staff pages) is replaced by the default. No open redirect.
const ALLOWED_PREFIXES = ['/staff', '/sw/staff'] as const;
const BACKSLASH = String.fromCharCode(92);
const SLASH = String.fromCharCode(47);
const CONTROL = /[\u0000-\u001f\u007f]/;
// A '.' or '..' segment once the path is decoded: a browser would walk up out of the staff pages.
const DOT_SEGMENT = new RegExp(`(^|${SLASH})\\.\\.?(${SLASH}|$)`);

export function safeNextPath(value: string | null | undefined, fallback: string): string {
  if (!value || value.length > 300) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes(BACKSLASH)) return fallback;
  if (CONTROL.test(value) || value.includes(':')) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (decoded.startsWith('//') || decoded.includes(BACKSLASH) || decoded.includes(':')) return fallback;
  if (DOT_SEGMENT.test(decoded.split('?')[0]!)) return fallback;
  const onStaff = ALLOWED_PREFIXES.some((prefix) => value === prefix || value.startsWith(`${prefix}/`) || value.startsWith(`${prefix}?`));
  return onStaff ? value : fallback;
}
