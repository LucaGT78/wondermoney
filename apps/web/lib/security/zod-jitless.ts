import { z } from "zod";

/**
 * Zod compiles object parsers with `new Function` when it can, and probes for that with a call
 * the Content-Security-Policy refuses (no `'unsafe-eval'`, lib/security/content-security-policy.ts).
 * The probe fails safely, but every page load would report a violation; jitless skips it. Imported
 * first by instrumentation-client.ts, before any schema parses.
 */
z.config({ jitless: true });
