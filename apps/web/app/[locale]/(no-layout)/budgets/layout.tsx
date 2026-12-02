import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { requireServerAuth } from "@/lib/auth/server-auth";
import { PrivacyModeBoundary } from "@/lib/privacy/PrivacyModeBoundary";
import { createMetadata } from "@/lib/utils/metadata";

export const generateMetadata = async ({
  params,
}: {
  params: Promise<{ locale: string }>;
}) => {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "navigation" });

  return createMetadata({ title: t("budgets"), description: t("budgets") });
};

export default async function PageLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  await requireServerAuth(locale);

  return <PrivacyModeBoundary>{children}</PrivacyModeBoundary>;
}
