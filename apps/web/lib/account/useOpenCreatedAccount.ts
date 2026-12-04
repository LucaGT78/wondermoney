"use client";

import { useCallback } from "react";

import { useRouter } from "@/i18n/navigation";
import type { Account } from "@/lib/api/account/useAccounts";

import { createdAccountHref } from "./offline-account-success";

/**
 * The post-create step every manual-account entry point shares, passed as the account dialog's
 * `onSuccess`: the new account opens on its own page, which offers its first transactions (a
 * statement to import or one to add). When the list cannot tell which account is new (`null`),
 * the person stays where they are, with the dialog's success toast.
 */
export function useOpenCreatedAccount() {
  const router = useRouter();
  return useCallback(
    (account: Pick<Account, "accountKey"> | null) => {
      if (account) router.push(createdAccountHref(account));
    },
    [router],
  );
}
