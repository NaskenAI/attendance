import { cn } from "cn";
import type { ComponentProps } from "react";

/** Shared by every field. Phones zoom the page when text in a field is under 16px, so it is larger on touch screens. */
export const controlClass =
  "block w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive pointer-coarse:text-[16px]";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(controlClass, "h-8 pointer-coarse:h-11", className)} {...props} />;
}
