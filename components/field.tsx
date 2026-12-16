import type { ComponentProps, ReactNode } from "react";

export const controlClass = "block min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2";

type FieldProps = {
  name: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  multiline?: boolean;
} & Omit<ComponentProps<"input"> & ComponentProps<"textarea">, "id" | "name" | "className" | "ref">;

/** A labelled text input with its hint and error message. */
export function Field({ name, label, hint, error, multiline, ...input }: FieldProps) {
  const describedBy = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ");
  const shared = {
    ...input,
    id: name,
    name,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy || undefined,
    className: `mt-1 ${controlClass}`,
  };
  return (
    <div>
      <label htmlFor={name} className="font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${name}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
      {error && (
        <p id={`${name}-error`} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** The result of the last submit, read out by screen readers. */
export function FormMessage({ saved, message }: { saved?: string; message?: string }) {
  return (
    <p aria-live="polite" className={saved ? "font-medium" : "font-medium text-danger"}>
      {saved ? `✓ ${saved}` : message}
    </p>
  );
}
