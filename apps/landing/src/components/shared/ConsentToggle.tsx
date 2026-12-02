import { CheckboxField } from "@/components/ui/checkbox";

type ConsentToggleProps = {
  readonly checked: boolean;
  readonly label: string;
  readonly description: string;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
};

export function ConsentToggle({
  checked,
  label,
  description,
  onChange,
  disabled = false,
}: ConsentToggleProps) {
  return (
    <CheckboxField
      variant="card"
      checked={checked}
      disabled={disabled}
      label={label}
      description={description}
      onChange={onChange}
    />
  );
}
