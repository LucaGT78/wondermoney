import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";

import { routing } from "@/i18n/routing";
import { getInstanceName } from "@/lib/instance-name.server";
import { buildOgImageResponse } from "@/lib/og/render-og-image";

export const runtime = "nodejs";
export const size = { height: 630, width: 1200 };
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  // Any first path segment reaches this route as a locale, including malformed addresses such as
  // `/icon.png%3F<hash>/opengraph-image`. Only the app's locales have an image.
  if (!hasLocale(routing.locales, locale)) {
    return new Response(null, { status: 404 });
  }
  const t = await getTranslations({ locale, namespace: "ogImage" });

  return buildOgImageResponse({
    headline: t("generic-headline"),
    instanceName: await getInstanceName(),
  });
}
