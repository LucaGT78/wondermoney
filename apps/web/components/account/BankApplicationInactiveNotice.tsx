"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { API_ERROR_CODE, getApiErrorCode } from "@/lib/api/errors";
import { enableBankingSetupDocsUrl } from "@/lib/docs-links";

/**
 * Whether Enable Banking refused a bank list or a new bank link because the
 * household's application is not active, or not activated yet
 * (`enable_banking_application_not_activated`).
 */
export function isBankApplicationInactiveError(error: unknown): boolean {
  return (
    getApiErrorCode(error) === API_ERROR_CODE.ENABLE_BANKING_APPLICATION_NOT_ACTIVATED
  );
}

/**
 * Says why no bank can be connected: Enable Banking does not accept the
 * application. Links to the bank provider settings, where a new key is added,
 * and to the setup guide. Onboarding leaves the settings link out: Settings is
 * guarded there and would send the person back to the first step.
 */
export default function BankApplicationInactiveNotice({
  settingsLink = true,
}: {
  settingsLink?: boolean;
}) {
  const t = useTranslations("bankProviderApplicationInactive");
  const locale = useLocale();

  return (
    <div
      role="alert"
      className="border-border flex flex-col items-start gap-2 rounded-lg border p-4 text-sm"
    >
      <p className="text-foreground">{t("body")}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {settingsLink ? (
          <Link
            href="/settings?tab=bank-provider"
            className="text-primary font-medium underline-offset-4 hover:underline focus-visible:underline"
          >
            {t("settings")}
          </Link>
        ) : null}
        <a
          href={enableBankingSetupDocsUrl(locale)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary font-medium underline-offset-4 hover:underline focus-visible:underline"
        >
          {t("guide")}
        </a>
      </div>
    </div>
  );
}
