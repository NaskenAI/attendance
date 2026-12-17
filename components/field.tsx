"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { notify } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";

type Notes = { label: string; hint?: ReactNode; error?: string };

/** The ids that tie a field to its help text and its error. */
const describedBy = (id: string, { hint, error }: Omit<Notes, "label">) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;

/** A label above a field, and help or an error below it. */
export function FieldFrame({ id, label, hint, error, children }: Notes & { id: string; children: ReactNode }) {
  return (
    // A grid, because Radix adds a hidden element that would take up space with margins.
    <div className="grid min-w-0 gap-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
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

export function Field({ name, id = name, label, hint, error, multiline, ...input }: FieldProps) {
  const shared = {
    ...input,
    id,
    name,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy(id, { hint, error }),
  };
  return (
    <FieldFrame {...{ id, label, hint, error }}>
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
    <FieldFrame {...{ id, label, hint, error }}>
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
        <SelectTrigger ref={trigger} id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { hint, error })}>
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

type CheckboxFieldProps = { name: string; label: string; hint?: ReactNode; defaultChecked?: boolean };

export function CheckboxField({ name, label, hint, defaultChecked = false }: CheckboxFieldProps) {
  const id = useId();
  const [checked, setChecked] = useState(defaultChecked);
  return (
    <div>
      {checked && <input type="hidden" name={name} value="on" />}
      <label className="flex min-h-9 cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
        {/* onClick, because Radix also reports React's reset of the form as a change. */}
        <Checkbox checked={checked} onClick={() => setChecked(!checked)} aria-describedby={hint ? id : undefined} />
        {label}
      </label>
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
