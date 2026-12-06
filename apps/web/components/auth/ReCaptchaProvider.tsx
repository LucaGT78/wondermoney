"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { GoogleReCaptchaProvider } from "react-google-recaptcha-v3";

import { getDocumentNonce } from "@/lib/security/document-nonce";
import { env } from "@/lib/utils/env";
import { canBypassRecaptchaForE2E } from "@/lib/utils/recaptcha-e2e-bypass";

interface ReCaptchaProviderProps {
  children: React.ReactNode;
}

const RecaptchaReloadContext = createContext<() => void>(() => {});

/**
 * Loads the reCAPTCHA script again, for a retry after it failed to load (a dropped connection, a
 * blocker since turned off). Outside the provider, or with no site key, it does nothing.
 */
export function useRecaptchaReload() {
  return useContext(RecaptchaReloadContext);
}

export function ReCaptchaProvider({ children }: ReCaptchaProviderProps) {
  const siteKey = env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const bypassRecaptcha = canBypassRecaptchaForE2E({
    appUrl: env.NEXT_PUBLIC_APP_URL,
    bypassFlag: env.NEXT_PUBLIC_E2E_BYPASS_RECAPTCHA,
    vercelEnv: env.NEXT_PUBLIC_VERCEL_ENV,
  });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  if (bypassRecaptcha) {
    return <>{children}</>;
  }

  if (!siteKey) {
    return <>{children}</>;
  }

  return (
    <RecaptchaReloadContext value={reload}>
      <GoogleReCaptchaProvider
        reCaptchaKey={siteKey}
        scriptProps={{
          async: true,
          defer: true,
          appendTo: "head",
          // A new id makes the provider remove the old script and add a new one, without
          // remounting the form below it.
          ...(attempt > 0 ? { id: `google-recaptcha-v3-${attempt}` } : {}),
          // reCAPTCHA hands it on to the scripts it loads (lib/security/content-security-policy.ts).
          nonce: getDocumentNonce(),
        }}
      >
        {children}
      </GoogleReCaptchaProvider>
    </RecaptchaReloadContext>
  );
}
