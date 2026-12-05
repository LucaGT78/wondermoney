import type { BetterAuthClientPlugin } from "better-auth/client";

/**
 * The authenticator code that adding a passkey to a two-factor account takes.
 *
 * The API checks it once, on the options request (`/passkey/generate-register-options`), in
 * `x-totp-code`, as it does for pairing a phone or creating an API token, and lets that session
 * finish the registration without it. better-auth's `passkey.addPasskey()` sends that request
 * without any of the caller's options, so the code is added here, by a fetch plugin on the auth
 * client, to the first options request a `withPasskeyStepUpCode` call makes, and to nothing else.
 *
 * Calls run one after another: a second call waits for the first to finish, so neither sends the
 * other's code.
 */
const OPTIONS_PATH = "/passkey/generate-register-options";

let pendingCode: null | string = null;
let queue: Promise<unknown> = Promise.resolve();

/** Runs `register` with `code` sent on its passkey options request, then forgets the code. */
export function withPasskeyStepUpCode<T>(
  code: string | undefined,
  register: () => Promise<T>,
): Promise<T> {
  const run = queue.then(async () => {
    pendingCode = code?.trim() || null;
    try {
      return await register();
    } finally {
      pendingCode = null;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

/** The code the running `withPasskeyStepUpCode` call has not sent yet, if any. */
export function pendingPasskeyStepUpCode(): null | string {
  return pendingCode;
}

function isOptionsRequest(url: string | URL): boolean {
  return (String(url).split("?")[0] ?? "").endsWith(OPTIONS_PATH);
}

/** The auth client plugin that puts the pending code on the options request, once. */
export const passkeyStepUpClient = () =>
  ({
    fetchPlugins: [
      {
        hooks: {
          onRequest(context) {
            if (pendingCode && isOptionsRequest(context.url)) {
              context.headers.set("x-totp-code", pendingCode);
              pendingCode = null;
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
