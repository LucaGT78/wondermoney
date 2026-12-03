import { NextRequest, NextResponse } from "next/server";

import {
  buildSafeAuthOrigin,
  resolveAuthLocale,
} from "@/lib/auth/auth-error-redirect";
import {
  CALCULATOR_HANDOFF_COOKIE_NAME,
  CALCULATOR_HANDOFF_MAX_AGE_SECONDS,
  CALCULATOR_HANDOFF_MAX_PAYLOAD_BYTES,
  calculatorHandoffDestinationPath,
  encodeCalculatorHandoffCookie,
  parseCalculatorHandoffPayload,
} from "@/lib/calculator-handoff/schema";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
} as const;

function isSecureRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim() === "https";
  }
  return request.nextUrl.protocol === "https:";
}

function getRedirectOrigin(request: NextRequest): string {
  return buildSafeAuthOrigin(request.nextUrl.origin) || request.nextUrl.origin;
}

function setClearedHandoffCookie(
  response: NextResponse,
  secure: boolean,
): void {
  response.cookies.set(CALCULATOR_HANDOFF_COOKIE_NAME, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure,
  });
}

async function readPayloadFromRequest(
  request: NextRequest,
): Promise<{ isJson: boolean; raw: unknown }> {
  const contentType = request.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const rawBody = await request.text();

  if (Buffer.byteLength(rawBody, "utf8") > CALCULATOR_HANDOFF_MAX_PAYLOAD_BYTES * 2) {
    return { isJson, raw: null };
  }

  if (isJson) {
    return { isJson: true, raw: rawBody };
  }

  const params = new URLSearchParams(rawBody);
  return { isJson: false, raw: params.get("payload") };
}

/**
 * Receives a user-initiated calculator handoff POST from `wonder.money`, validates the payload,
 * stores it in a short-lived `HttpOnly; SameSite=Lax` cookie, and responds with `303 See Other`
 * to a clean review URL containing no personal figures or query parameters.
 */
export async function POST(request: NextRequest) {
  const secure = isSecureRequest(request);
  const { isJson, raw } = await readPayloadFromRequest(request);
  const payload = parseCalculatorHandoffPayload(raw);

  if (!payload) {
    if (isJson) {
      const badRequest = NextResponse.json(
        { error: "invalid_handoff" },
        { headers: NO_STORE_HEADERS, status: 400 },
      );
      setClearedHandoffCookie(badRequest, secure);
      return badRequest;
    }

    const fallbackLocale = resolveAuthLocale(
      request.cookies.get("NEXT_LOCALE")?.value ?? "en",
    );
    const fallbackUrl = new URL(
      `/${fallbackLocale}/budgets/from-calculator`,
      getRedirectOrigin(request),
    );
    const redirectResponse = NextResponse.redirect(fallbackUrl, {
      headers: NO_STORE_HEADERS,
      status: 303,
    });
    setClearedHandoffCookie(redirectResponse, secure);
    return redirectResponse;
  }

  const destinationUrl = new URL(
    calculatorHandoffDestinationPath(payload),
    getRedirectOrigin(request),
  );
  const response = NextResponse.redirect(destinationUrl, {
    headers: NO_STORE_HEADERS,
    status: 303,
  });

  response.cookies.set(
    CALCULATOR_HANDOFF_COOKIE_NAME,
    encodeCalculatorHandoffCookie(payload),
    {
      httpOnly: true,
      maxAge: CALCULATOR_HANDOFF_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure,
    },
  );

  return response;
}

/** Clears any pending calculator handoff cookie after the user saves or discards it. */
export async function DELETE(request: NextRequest) {
  const response = new NextResponse(null, {
    headers: NO_STORE_HEADERS,
    status: 204,
  });
  setClearedHandoffCookie(response, isSecureRequest(request));
  return response;
}
