// The Content-Security-Policy sent with every page. The browser only ever talks to this site: the database,
// the document service and the language model are called from the server, never from the page, so connect-src
// is 'self' alone.
//
// Scripts allow 'unsafe-inline' because the app uses Cache Components (partial prerendering): the prerendered
// shell carries Next's inline scripts, and a per-request nonce cannot reach a page built ahead of time
// (Next's CSP guide, "Without Nonces"). Every other source is this site only.
//
// In development React needs 'unsafe-eval' for its error overlay. On a Vercel preview deployment Vercel adds its
// comment toolbar from vercel.live; production never allows it.

export interface CspOptions {
  dev: boolean;
  preview: boolean;
}

const VERCEL_TOOLBAR = {
  script: ['https://vercel.live'],
  style: ['https://vercel.live'],
  img: ['https://vercel.live', 'https://vercel.com'],
  font: ['https://vercel.live', 'https://assets.vercel.com'],
  connect: ['https://vercel.live', 'wss://ws-us3.pusher.com'],
  frame: ['https://vercel.live'],
};

export function contentSecurityPolicy({ dev, preview }: CspOptions): string {
  const extra = (list: string[]) => (preview ? list : []);
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), ...extra(VERCEL_TOOLBAR.script)]],
    ['style-src', ["'self'", "'unsafe-inline'", ...extra(VERCEL_TOOLBAR.style)]],
    ['img-src', ["'self'", 'data:', 'blob:', ...extra(VERCEL_TOOLBAR.img)]],
    ['font-src', ["'self'", ...extra(VERCEL_TOOLBAR.font)]],
    ['connect-src', ["'self'", ...extra(VERCEL_TOOLBAR.connect)]],
    ['frame-src', preview ? VERCEL_TOOLBAR.frame : ["'none'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}
