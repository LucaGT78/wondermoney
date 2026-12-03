import type { Lang } from "@/lib/i18nLocale";
import { formatMoney, toIntlLocale } from "@/lib/numberFormat";

/** kWh with as many decimals as the size needs: 0.32 kWh, 9.7 kWh, 183 kWh, never "6.00". */
export function formatKwh(locale: Lang, kwh: number): string {
  const decimals = kwh >= 100 ? 0 : kwh >= 10 ? 1 : 2;
  return `${new Intl.NumberFormat(toIntlLocale(locale), { maximumFractionDigits: decimals }).format(kwh)} kWh`;
}

/** Euro to the cent, or to a tenth of a cent under 10 cents, so a small use never shows 0. */
export function formatEnergyCost(locale: Lang, cost: number): string {
  return formatMoney(locale, cost, { decimals: cost > 0 && cost < 0.1 ? 3 : 2 });
}
