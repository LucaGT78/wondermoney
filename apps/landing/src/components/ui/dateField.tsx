import * as React from "react";

import { Field, fieldDescribedBy } from "./field";
import { Input, type InputProps } from "./input";

export type DateFieldProps = Omit<InputProps, "id" | "type" | "value" | "onChange"> & {
  readonly id: string;
  readonly label: React.ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly help?: React.ReactNode;
  readonly error?: string;
  readonly fieldClassName?: string;
};

/**
 * Composed ISO date field (`Field` + `Input type="date"`): keeps label, error, help,
 * `aria-invalid` and `aria-describedby` identical across every tool that asks for a calendar date.
 */
export function DateField({
  id,
  label,
  value,
  onChange,
  help,
  error,
  fieldClassName,
  "aria-describedby": ariaDescribedBy,
  ...inputProps
}: DateFieldProps) {
  const { describedBy } = fieldDescribedBy(id, { error, help });
  const combinedDescribedBy = [ariaDescribedBy, describedBy].filter(Boolean).join(" ") || undefined;

  return (
    <Field id={id} label={label} help={help} error={error} className={fieldClassName}>
      <Input
        id={id}
        type="date"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={combinedDescribedBy}
        {...inputProps}
      />
    </Field>
  );
}
