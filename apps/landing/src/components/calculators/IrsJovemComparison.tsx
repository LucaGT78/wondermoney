import CalculatorResult from "./CalculatorResult";
import { useTranslations } from "@/lib/reactTranslations";
import { formatMoney } from "@/lib/numberFormat";

export default function IrsJovemComparison({ id, standardCents, jovemCents, kind, filing }: {
  id: string;
  standardCents: number;
  jovemCents: number;
  kind: "annual" | "payroll";
  filing?: "Joint" | "Separate";
}) {
  const { t, locale } = useTranslations();
  const copy = (key: string) => t(`tools.irsJovem.${key}`);
  const money = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });
  return <section className="space-y-3 rounded-md bg-muted p-4" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`} className="text-sm font-semibold text-foreground">{copy(`${kind}${filing ?? ""}Title`)}</h3>
    <CalculatorResult items={[
      { label: copy("without"), value: money(standardCents), id: `${id}-without` },
      { label: copy("with"), value: money(jovemCents), id: `${id}-with` },
      { label: copy("difference"), value: money(jovemCents - standardCents), id: `${id}-difference` },
    ]} />
    <p className="text-sm text-muted-foreground">{copy(`${kind}Note`)}</p>
  </section>;
}
