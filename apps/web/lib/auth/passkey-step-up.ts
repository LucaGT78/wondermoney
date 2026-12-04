import type { BetterAuthClientPlugin } from "better-auth/client";

/**
 * The authenticator code that adding a passkey to a two-factor account takes.
 *
 * The API asks for it on both registration requests (`/passkey/generate-register-options` and
 * `/passkey/verify-registration`), in `x-totp-code`, as it does for pairing a phone or creating
 * an API token. better-auth's `passkey.addPasskey()` sends the first request without any of the
 * caller's options, so the code is added here, by a fetch plugin on the auth client, for the
 * length of one `withPasskeyStepUpCode` call and only to those two paths.
 */
const REGISTRATION_PATHS = [
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

let pendingCode: null | string = null;

/** Runs `register` with `code` sent on its passkey registration requests, then forgets it. */
export async function withPasskeyStepUpCode<T>(
  code: string | undefined,
  register: () => Promise<T>,
): Promise<T> {
  pendingCode = code?.trim() || null;
  try {
    return await register();
  } finally {
    pendingCode = null;
  }
}

/** The code `withPasskeyStepUpCode` is sending right now, if any. */
export function pendingPasskeyStepUpCode(): null | string {
  return pendingCode;
}

function isRegistrationRequest(url: string | URL): boolean {
  const path = String(url).split("?")[0] ?? "";
  return REGISTRATION_PATHS.some((candidate) => path.endsWith(candidate));
}

/** The auth client plugin that puts the pending code on the registration requests. */
export const passkeyStepUpClient = () =>
  ({
    fetchPlugins: [
      {
        hooks: {
          onRequest(context) {
            if (pendingCode && isRegistrationRequest(context.url)) {
              context.headers.set("x-totp-code", pendingCode);
            }
            return context;
          },
        },
        id: "passkey-step-up",
        name: "passkey-step-up",
      },
    ],
    id: "passkey-step-up",
  }) satisfies BetterAuthClientPlugin;
