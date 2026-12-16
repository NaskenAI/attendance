"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

const styles = {
  primary: "bg-accent text-on-accent border-transparent",
  secondary: "bg-surface text-text border-line",
  danger: "bg-surface text-danger border-danger",
};

type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof styles;
  pendingLabel?: string;
};

/** A submit button that disables itself while its form is being sent. */
export function SubmitButton({ variant = "primary", pendingLabel, children, className = "", ...props }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`min-h-11 cursor-pointer rounded-lg border px-4 py-2 font-medium disabled:cursor-wait disabled:opacity-60 ${styles[variant]} ${className}`}
      {...props}
    >
      {pending ? (pendingLabel ?? children) : children}
    </button>
  );
}
