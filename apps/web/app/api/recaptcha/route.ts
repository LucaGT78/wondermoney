import { NextRequest, NextResponse } from "next/server";

import type { RecaptchaVerifyResponse } from "@/lib/auth/recaptcha";
import { env } from "@/lib/utils/env";
import { canBypassRecaptchaForE2E } from "@/lib/utils/recaptcha-e2e-bypass";

const RECAPTCHA_SECRET_KEY = process.env.RECAPTCHA_SECRET_KEY;
const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";
const MIN_SCORE = 0.5;
/** How long Google may take to answer before the check is called unreachable. */
const SITEVERIFY_TIMEOUT_MS = 10_000;

function canBypassRecaptchaConfiguration() {
  return canBypassRecaptchaForE2E({
    appUrl: env.NEXT_PUBLIC_APP_URL,
    bypassFlag: env.E2E_BYPASS_RECAPTCHA,
    vercelEnv: process.env.VERCEL_ENV,
  });
}

interface RecaptchaResponse {
  success: boolean;
  score: number;
  action: string;
  challenge_ts: string;
  hostname: string;
  "error-codes"?: string[];
}

export type { RecaptchaVerifyResponse };

/** Asks Google about the token; undefined when Google could not be reached or did not answer JSON. */
async function siteverify(secret: string, token: string): Promise<RecaptchaResponse | undefined> {
  try {
    const response = await fetch(RECAPTCHA_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ secret, response: token }).toString(),
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    return (await response.json()) as RecaptchaResponse;
  } catch {
    return undefined;
  }
}

/**
 * Every refusal carries a `reason` (`RECAPTCHA_REJECT_REASONS`), which the sign-up form reports
 * with the HTTP status when the check fails.
 */
export async function POST(request: NextRequest) {
  let body: { token?: unknown; forceFailure?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json<RecaptchaVerifyResponse>(
      { success: false, error: "Invalid request", reason: "invalid_request" },
      { status: 400 },
    );
  }
  const token = typeof body?.token === "string" ? body.token : undefined;

  // Allow forcing failure in development for testing
  if (body?.forceFailure === true && process.env.NODE_ENV === "development") {
    return NextResponse.json<RecaptchaVerifyResponse>(
      {
        success: false,
        error: "Forced failure for testing",
        reason: "forced_failure",
        score: 0.1,
        action: "signup",
      },
      { status: 400 },
    );
  }

  if (canBypassRecaptchaConfiguration()) {
    return NextResponse.json<RecaptchaVerifyResponse>({
      success: true,
      score: 1,
      action: "non_production_bypass",
    });
  }

  if (!token) {
    return NextResponse.json<RecaptchaVerifyResponse>(
      { success: false, error: "Token is required", reason: "token_missing" },
      { status: 400 },
    );
  }

  if (!RECAPTCHA_SECRET_KEY) {
    return NextResponse.json<RecaptchaVerifyResponse>(
      { success: false, error: "reCAPTCHA is not configured", reason: "not_configured" },
      { status: 503 },
    );
  }

  const data = await siteverify(RECAPTCHA_SECRET_KEY, token);
  if (!data) {
    console.error("reCAPTCHA verification error: siteverify unreachable");
    return NextResponse.json<RecaptchaVerifyResponse>(
      { success: false, error: "Verification failed", reason: "siteverify_unreachable" },
      { status: 502 },
    );
  }

  if (!data.success) {
    return NextResponse.json<RecaptchaVerifyResponse>(
      {
        success: false,
        error: "reCAPTCHA verification failed",
        reason: "google_rejected",
        errorCodes: data["error-codes"],
      },
      { status: 400 },
    );
  }

  if (data.score < MIN_SCORE) {
    return NextResponse.json<RecaptchaVerifyResponse>(
      {
        success: false,
        error: "Low reCAPTCHA score",
        reason: "low_score",
        score: data.score,
        action: data.action,
        hostname: data.hostname,
      },
      { status: 400 },
    );
  }

  return NextResponse.json<RecaptchaVerifyResponse>({
    success: true,
    score: data.score,
    action: data.action,
    hostname: data.hostname,
  });
}
