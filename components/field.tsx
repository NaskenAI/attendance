"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { HelpTip } from "@/components/help-tip";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { notify } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";

type Notes = {
  label: string;
  /**
   * The one-line hint behind the ⓘ: what to enter and why it matters. Only where the meaning isn't obvious;
   * tests/unit/field-help.test.ts lists which fields have one and which are exempt.
   */
  help?: string;
  /** Shows "Required" after the label. Optional fields say "(optional)" in their label. */
  required?: boolean;
  /** Help that stays visible under the field, such as an important warning. */
  hint?: ReactNode;
  error?: string;
};

/** The ids that tie a field to its hint, its help text and its error. */
const describedBy = (id: string, { help, hint, error }: Pick<Notes, "help" | "hint" | "error">) =>
  [help && `${id}-help`, hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;

/** The label, its ⓘ and "Required". */
export function FieldLabel({ id, label, help, required, htmlFor = true }: Pick<Notes, "label" | "help" | "required"> & { id: string; htmlFor?: boolean }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-1">
      {htmlFor ? (
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
      ) : (
        <span id={`${id}-label`} className="font-medium">
          {label}
        </span>
      )}
      {help && <HelpTip id={`${id}-help`} label={label} text={help} />}
      {required && <span className="text-xs text-muted-foreground">Required</span>}
    </span>
  );
}

/** The heading of a group of checkboxes or options, with its ⓘ. Each control in the group points at `${id}-help`. */
export function FieldLegend({ id, label, help, required, className }: Pick<Notes, "label" | "help" | "required"> & { id: string; className?: string }) {
  return (
    <legend className={className}>
      <span className="flex flex-wrap items-baseline gap-x-1">
        <span className="font-medium">{label}</span>
        {help && <HelpTip id={`${id}-help`} label={label} text={help} />}
        {required && <span className="text-xs text-muted-foreground">Required</span>}
      </span>
    </legend>
  );
}

/**
 * For a checkbox on each row of a list (ticking a to-do done, marking attendance): one hint for the whole list that
 * screen readers read with each checkbox. These are list controls rather than form fields, so they have no ⓘ.
 */
export function ListHint({ id, text }: { id: string; text: string }) {
  return (
    <span id={`${id}-help`} hidden>
      {text}
    </span>
  );
}

/** A label above a field, and help or an error below it. */
export function FieldFrame({ id, label, help, required, hint, error, children }: Notes & { id: string; children: ReactNode }) {
  return (
    // A grid, because Radix adds a hidden element that would take up space with margins.
    <div className="grid min-w-0 gap-1">
      <FieldLabel id={id} label={label} help={help} required={required} />
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

type FieldProps = Notes & {
  name: string;
  /** Needed only when the same field appears more than once on a page. */
  id?: string;
  multiline?: boolean;
} & Omit<ComponentProps<"input"> & ComponentProps<"textarea">, "id" | "name" | "className" | "ref">;

export function Field({ name, id = name, label, help, required, hint, error, multiline, ...input }: FieldProps) {
  const shared = {
    ...input,
    id,
    name,
    required,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy(id, { help, hint, error }),
  };
  return (
    <FieldFrame {...{ id, label, help, required, hint, error }}>
      {multiline ? <Textarea rows={3} {...shared} /> : <Input type="text" {...shared} />}
    </FieldFrame>
  );
}

/** Radix keeps "" for "nothing chosen", so an option such as "Anyone" needs a value of its own. */
const EMPTY = "(empty)";

type SelectFieldProps = Notes & {
  id: string;
  /** Sends the choice with the form. */
  name?: string;
  options: { value: string; label: string }[];
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
};

export function SelectField({
  id,
  name,
  label,
  help,
  required,
  hint,
  error,
  options,
  placeholder,
  value,
  defaultValue = "",
  onValueChange,
  disabled,
}: SelectFieldProps) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const trigger = useRef<HTMLButtonElement>(null);
  const resetting = useRef(false);
  // React resets a form after its action runs, and Radix reports that as someone choosing the first value again.
  useEffect(() => {
    const form = trigger.current?.form;
    const ignore = () => {
      resetting.current = true;
      queueMicrotask(() => (resetting.current = false));
    };
    form?.addEventListener("reset", ignore, { capture: true });
    return () => form?.removeEventListener("reset", ignore, { capture: true });
  }, []);
  const hasEmpty = options.some((option) => option.value === "");
  return (
    <FieldFrame {...{ id, label, help, required, hint, error }}>
      {name && <input type="hidden" name={name} value={current} />}
      <Select
        value={current === "" && hasEmpty ? EMPTY : current}
        disabled={disabled}
        onValueChange={(chosen) => {
          if (resetting.current) return;
          const next = chosen === EMPTY ? "" : chosen;
          setOwn(next);
          onValueChange?.(next);
        }}
      >
        <SelectTrigger ref={trigger} id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { help, hint, error })}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value || EMPTY}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldFrame>
  );
}

type CheckboxFieldProps = { name: string; label: string; help: string; hint?: ReactNode; defaultChecked?: boolean };

export function CheckboxField({ name, label, help, hint, defaultChecked = false }: CheckboxFieldProps) {
  const id = useId();
  const [checked, setChecked] = useState(defaultChecked);
  return (
    <div>
      {checked && <input type="hidden" name={name} value="on" />}
      <span className="flex flex-wrap items-center gap-x-1">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
          {/* onClick, because Radix also reports React's reset of the form as a change. */}
          <Checkbox checked={checked} onClick={() => setChecked(!checked)} aria-describedby={[`${id}-help`, hint && id].filter(Boolean).join(" ")} />
          {label}
        </label>
        <HelpTip id={`${id}-help`} label={label} text={help} />
      </span>
      {hint && (
        <p id={id} className="pl-8 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

type Result = { saved?: string; message?: string };

/** What came of the last submit: a toast when it worked, and words beside the form when it did not. */
export function FormMessage({ state }: { state: Result }) {
  useEffect(() => {
    if (state.saved) notify(state.saved);
  }, [state]);
  return (
    <p aria-live="polite" className="text-destructive empty:hidden">
      {state.message}
    </p>
  );
}
