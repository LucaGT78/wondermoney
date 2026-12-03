/**
 * The web app's Content-Security-Policy, set per request by `proxy.ts` (#1027).
 *
 * Scripts are nonce-based: a fresh nonce per request, `'strict-dynamic'` so the scripts the
 * app's own nonced scripts load (webpack chunks, Sentry, PostHog, Google Tag Manager, reCAPTCHA)
 * run, and nothing else, inline or external. Next.js reads the nonce from the request's
 * Content-Security-Policy header and stamps it on its own scripts; the root layout reads
 * `x-nonce` for the inline script next-themes renders. Every page already renders per request
 * (the layouts read the session and the instance name), so the nonce costs no static rendering.
 *
 * Images and network requests are allowed to any HTTPS origin on purpose:
 * - logos of banks, exchanges and assets come from whatever host the data names;
 * - file uploads and attachment thumbnails go straight to the object store through presigned
 *   URLs, and only the API knows that store's address (`S3_PUBLIC_ENDPOINT`);
 * - the optional analytics and error reporting post to their own hosts.
 * An HTTPS-wide `img-src` already lets a script that got past `script-src` send data out, so a
 * host list in `connect-src` would add little. Plain HTTP is allowed as well only when the app
 * itself is served over HTTP (a self-hosted instance on a LAN with the store on another port);
 * an HTTPS page could not reach an HTTP origin anyway.
 *
 * Google Tag Manager's Custom JavaScript variables need `eval` and are not supported under this
 * policy: no `'unsafe-eval'` is added for them. Custom HTML tags work (Tag Manager hands them the
 * nonce).
 *
 * There is no `upgrade-insecure-requests`: it would rewrite a plain-HTTP instance's API and
 * store addresses to HTTPS and break it. There is no report endpoint either: a violation report
 * carries the page address, and it would leave without the crash-report consent Sentry honours.
 */

type Env = Readonly<Record<string, string | undefined>>;

/** The request header that carries the nonce to the root layout. */
export const NONCE_HEADER = "x-nonce";

const DEFAULT_API_URL = "http://localhost:3001";

/** reCAPTCHA v3 runs its challenge in an invisible frame from these. */
const RECAPTCHA_FRAME_SOURCES = [
  "https://www.google.com/recaptcha/",
  "https://recaptcha.google.com/recaptcha/",
];

/** Google Tag Manager and GA4 run a service worker from a frame on this host. */
const GTM_FRAME_SOURCES = ["https://www.googletagmanager.com"];

export interface CspConfig {
  /** The API's origin, which the browser calls for data and sign-in. */
  apiOrigin: null | string;
  /** Whether the app is served over plain HTTP, so HTTP origins are reachable too. */
  allowPlainHttp: boolean;
  /** Whether reCAPTCHA is configured, which needs its frame. */
  recaptcha: boolean;
  /** Whether a Google Tag Manager container is configured, which needs its frame. */
  googleTagManager: boolean;
  /** `next dev`: React's dev tooling needs `eval`, and hot reloading a WebSocket. */
  development: boolean;
}

function originOf(url: null | string | undefined): null | string {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.origin
      : null;
  } catch {
    return null;
  }
}

const read = (env: Env, key: string): null | string => env[key]?.trim() || null;

export function resolveCspConfig(env: Env): CspConfig {
  const appUrl = read(env, "NEXT_PUBLIC_APP_URL");
  return {
    // The same value, and the same default, the API client uses (`lib/api/api.ts`).
    apiOrigin: originOf(read(env, "NEXT_PUBLIC_API_URL") ?? DEFAULT_API_URL),
    // Unset (local development, CI) counts as HTTP.
    allowPlainHttp: !appUrl || appUrl.toLowerCase().startsWith("http:"),
    recaptcha: read(env, "NEXT_PUBLIC_RECAPTCHA_SITE_KEY") !== null,
    // The container AnalyticsInit loads (`lib/utils/analytics-enabled.ts`).
    googleTagManager: read(env, "NEXT_PUBLIC_GTM_ID") !== null,
    development: env.NODE_ENV === "development",
  };
}

/**
 * `NEXT_PUBLIC_*` values are inlined at build time (the self-hosting image writes the
 * container's values over placeholders when it starts), so each is read by its literal name.
 */
export const cspConfig: CspConfig = resolveCspConfig({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
  NODE_ENV: process.env.NODE_ENV,
});

/** 128 random bits, base64: a new one for every response. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function buildContentSecurityPolicy(
  config: CspConfig,
  nonce: string,
): string {
  const http = config.allowPlainHttp ? ["http:"] : [];
  const frames = [
    ...(config.recaptcha ? RECAPTCHA_FRAME_SOURCES : []),
    ...(config.googleTagManager ? GTM_FRAME_SOURCES : []),
  ];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // `'self'` is ignored next to `'strict-dynamic'` by current browsers; it is the fallback
    // for older ones.
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(config.development ? ["'unsafe-eval'"] : []),
    ],
    // Inline styles: Radix positioning, Recharts, next/font and the chart colour tokens.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:", ...http],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      ...(config.apiOrigin ? [config.apiOrigin] : []),
      "https:",
      ...http,
      ...(config.development ? ["ws:", "wss:"] : []),
    ],
    // Sentry's session replay compresses in a worker it starts from a blob.
    "worker-src": ["'self'", "blob:"],
    "frame-src": frames.length > 0 ? frames : ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    // Clickjacking: no site may frame any page (the OAuth consent page above all).
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${[...new Set(sources)].join(" ")}`)
    .join("; ");
}
