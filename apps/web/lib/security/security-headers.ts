/**
 * Response headers every deployment of the web app sends, whatever hosts it (#1027). They are
 * the same for every response, so `next.config.ts` sets them on all paths; the
 * Content-Security-Policy carries a per-request nonce and comes from `proxy.ts` instead
 * (`content-security-policy.ts`).
 */

export interface SecurityHeader {
  key: string;
  value: string;
}

/**
 * Features the app never uses, denied to it and to anything it loads. Passkeys
 * (`publickey-credentials-*`) and the clipboard are used, so they keep the default (this origin).
 */
const DENIED_FEATURES = [
  "accelerometer",
  "browsing-topics",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "usb",
];

export function securityHeaders({
  production,
}: {
  production: boolean;
}): SecurityHeader[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Older browsers' half of the CSP's `frame-ancestors 'none'`.
    { key: "X-Frame-Options", value: "DENY" },
    {
      key: "Permissions-Policy",
      value: DENIED_FEATURES.map((feature) => `${feature}=()`).join(", "),
    },
    // Two years. Browsers ignore it over plain HTTP, and on a connection with certificate
    // errors, so a self-hosted instance on http:// or with a self-signed certificate is not
    // affected. Left out of `next dev`, where an HTTPS localhost would pin itself to HTTPS.
    ...(production
      ? [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ]
      : []),
  ];
}
