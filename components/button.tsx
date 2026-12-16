"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass, type ButtonVariant } from "./button-styles";

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  pendingLabel?: string;
};

/** A submit button that disables itself while its form is being sent. */
export function SubmitButton({
  variant = "primary",
  pendingLabel,
  children,
  className = "",
  disabled,
  ...props
}: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} className={`${buttonClass(variant)} ${className}`} {...props}>
      {pending ? (pendingLabel ?? children) : children}
    </button>
  );
}
