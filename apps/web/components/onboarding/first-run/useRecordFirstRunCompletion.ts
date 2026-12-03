"use client";

import { useCallback } from "react";

import { track } from "@/lib/analytics/track";
import useCompleteVersionedOnboarding from "@/lib/api/user/useCompleteVersionedOnboarding";
import { saveFirstRunCompletion } from "@/lib/onboarding/firstRunOnboarding";

/**
 * Saves that first run is done, here and on the server, and counts it: `onboarding_completed` is
 * tracked when the completion is first saved (the completion step's arrival, or a restore), once
 * per completion, never on a button the person may not press. Repeating it saves again and
 * tracks nothing. The server call is idempotent and best-effort: it never blocks the flow.
 */
export function useRecordFirstRunCompletion() {
  const { mutate } = useCompleteVersionedOnboarding();

  return useCallback(
    (userId: string) => {
      if (saveFirstRunCompletion(userId)) track("onboarding_completed");
      mutate();
    },
    [mutate],
  );
}
