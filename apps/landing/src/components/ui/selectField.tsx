import * as React from "react";

import { Field, fieldDescribedBy } from "./field";
import { Select, type SelectProps } from "./select";

export interface SelectFieldOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export type SelectFieldProps<T extends string = string> = Omit<
  SelectProps,
  "id" | "value" | "onChange" | "children"
> & {
  readonly id: string;
  readonly label: React.ReactNode;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly options?: ReadonlyArray<SelectFieldOption<T>>;
  readonly children?: React.ReactNode;
  readonly help?: React.ReactNode;
  readonly error?: string;
  readonly fieldClassName?: string;
};

/**
 * Composed dropdown field (`Field` + `Select`): label, styled native select, optional error and
 * help messages wired via `aria-invalid` and `aria-describedby`. Pass `options` for standard flat
 * lists or `children` for `<optgroup>` lists.
 */
export function SelectField<T extends string = string>({
  id,
  label,
  value,
  onChange,
  options,
  children,
  help,
  error,
  fieldClassName,
  "aria-describedby": ariaDescribedBy,
  ...selectProps
}: SelectFieldProps<T>) {
  const { describedBy } = fieldDescribedBy(id, { error, help });
  const combinedDescribedBy = [ariaDescribedBy, describedBy].filter(Boolean).join(" ") || undefined;

  return (
    <Field id={id} label={label} help={help} error={error} className={fieldClassName}>
      <Select
        id={id}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value as T)}
        aria-invalid={error ? true : undefined}
        aria-describedby={combinedDescribedBy}
        {...selectProps}
      >
        {options
          ? options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))
          : children}
      </Select>
    </Field>
  );
}
