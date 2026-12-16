import type { ComponentProps, ReactNode } from "react";

export const controlClass = "block min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2";

type FieldProps = {
  name: string;
  /** Needed only when the same field appears more than once on a page. */
  id?: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  multiline?: boolean;
} & Omit<ComponentProps<"input"> & ComponentProps<"textarea">, "id" | "name" | "className" | "ref">;

/** A labelled text input with its hint and error message. */
export function Field({ name, id = name, label, hint, error, multiline, ...input }: FieldProps) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  const shared = {
    ...input,
    id,
    name,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy || undefined,
    className: `mt-1 ${controlClass}`,
  };
  return (
    <div>
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-danger">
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
