"use client";

import { AlertCircle } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

/**
 * "This account is no longer available at your bank since 1 Dec 2026", on a bank-linked account the
 * bank no longer gives access to (`bankUnavailableSince`): closed there, or left out of the consent.
 * The connection's own error only says one of its accounts is gone; this names the account. Renders
 * nothing while the bank still gives access, or when there is no valid date.
 */
export function AccountBankUnavailable({
  bankUnavailableSince,
  className,
}: {
  bankUnavailableSince?: string | null;
  className?: string;
}) {
  const t = useTranslations();
  const format = useFormatter();
  if (!bankUnavailableSince) return null;
  const since = new Date(bankUnavailableSince);
  if (Number.isNaN(since.getTime())) return null;
  return (
    <p
      className={cn(
        "text-warning-text flex items-start gap-1 text-xs font-medium",
        className,
      )}
      data-testid="account-bank-unavailable"
    >
      <AlertCircle className="mt-px size-3 shrink-0" aria-hidden />
      <span>
        {t("account-bank-unavailable", {
          date: format.dateTime(since, { dateStyle: "medium" }),
        })}
      </span>
    </p>
  );
}

export default AccountBankUnavailable;
