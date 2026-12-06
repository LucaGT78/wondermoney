import { z } from "zod";

import { env } from "@/lib/utils/env";
import { canBypassRecaptchaForE2E } from "@/lib/utils/recaptcha-e2e-bypass";

export const signupFormSchema = z.object({
  email: z.email("Invalid email"),
  inviteToken: z.string().optional(),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export type SignupFormSchema = z.infer<typeof signupFormSchema>;

/**
 * The request header a sign-up from a household invite carries the invite's token in. With
 * `SIGNUP_MODE=invite` the API admits a password sign-up only with it.
 */
export const INVITE_TOKEN_HEADER = "x-invite-token";

// better-auth's signUp.email requires a non-empty `name`, but the signup
// form only collects email + password. Derive a reasonable default from the
// email's local part — users can rename themselves later in settings.
export function deriveNameFromEmail(email: string): string {
  return email.split("@")[0] || email;
}

/**
 * reCAPTCHA is optional: an instance without a site key (a self-hosted server, by default) has
 * no captcha to run, and signup must not fail for want of one.
 */
export function isRecaptchaConfigured() {
  return Boolean(env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY);
}

/** How long a submit waits for a reCAPTCHA script still loading before calling it unavailable. */
export const RECAPTCHA_SCRIPT_WAIT_MS = 5_000;

export function canBypassRecaptchaClientFailure() {
  return canBypassRecaptchaForE2E({
    appUrl: env.NEXT_PUBLIC_APP_URL,
    bypassFlag: env.NEXT_PUBLIC_E2E_BYPASS_RECAPTCHA,
    vercelEnv: env.NEXT_PUBLIC_VERCEL_ENV,
  });
}
