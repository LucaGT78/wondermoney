import CalculatorInput from "./CalculatorInput";
import { CheckboxField } from "@/components/ui/checkbox";
import { SelectField } from "@/components/ui/selectField";
import { useTranslations } from "@/lib/reactTranslations";
import { validIrsJovem, irsJovemRateBp, type IrsJovemInput } from "@/lib/calculators/irsJovem";

export default function IrsJovemFields({ id, value, onChange }: {
  id: string;
  value?: IrsJovemInput;
  onChange: (value: IrsJovemInput | undefined) => void;
}) {
  const { t } = useTranslations();
  const copy = (key: string) => t(`tools.irsJovem.${key}`);
  return (
    <fieldset className="space-y-4 rounded-md bg-muted p-4">
      <CheckboxField id={`${id}-enabled`} label={copy("enabled")} checked={!!value}
        onChange={checked => onChange(checked ? { age: 25, year: 1, conditionsMet: false } : undefined)} />
      {value && <>
        <CalculatorInput id={`${id}-age`} label={copy("age")} value={value.age} min={0} max={35}
          onChange={age => onChange({ ...value, age })} helpText={copy("ageHelp")} />
        <SelectField id={`${id}-year`} label={copy("year")} value={String(value.year)}
          options={Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1),
            label: t("tools.irsJovem.yearOption", { year: String(i + 1), rate: String(irsJovemRateBp(i + 1) / 100) }) }))}
          onChange={year => onChange({ ...value, year: Number(year) })} help={copy("yearHelp")} />
        <CheckboxField id={`${id}-conditions`} label={copy("conditions")} description={copy("conditionsHelp")}
          checked={value.conditionsMet} onChange={conditionsMet => onChange({ ...value, conditionsMet })}
          error={!validIrsJovem(value) ? copy("error") : undefined} />
      </>}
    </fieldset>
  );
}
