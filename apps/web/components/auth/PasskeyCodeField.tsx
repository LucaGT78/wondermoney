"use client";

import { useTranslations } from "next-intl";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/Label";
import { Text } from "@/components/ui/Typography";

/**
 * The authenticator code a two-factor account adds a passkey with, laid out like the code field
 * for an API token or pairing the mobile app.
 */
export function PasskeyCodeField({
  id,
  onChange,
  value,
}: {
  id: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t("passkeys-totp-label")}</Label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        maxLength={6}
        placeholder="123456"
        onChange={(event) => onChange(event.target.value)}
      />
      <Text variant="mutedText">{t("passkeys-totp-hint")}</Text>
    </div>
  );
}
