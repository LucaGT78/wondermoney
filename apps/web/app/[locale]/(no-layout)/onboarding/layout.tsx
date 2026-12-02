import type { ReactNode } from "react";

import FirstRunOnboardingRouteShell from "@/components/onboarding/first-run/FirstRunOnboardingRouteShell";
import { requireServerAuth } from "@/lib/auth/server-auth";
import { PrivacyModeBoundary } from "@/lib/privacy/PrivacyModeBoundary";

export default async function OnboardingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  await requireServerAuth(locale);

  return (
    <PrivacyModeBoundary>
      <FirstRunOnboardingRouteShell>{children}</FirstRunOnboardingRouteShell>
    </PrivacyModeBoundary>
  );
}
