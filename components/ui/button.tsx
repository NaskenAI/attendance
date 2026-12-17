import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";

export const buttonVariants = cva(
  "inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border py-1 text-center text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary)_90%,var(--foreground))]",
        outline: "border-border bg-card text-foreground hover:bg-muted aria-pressed:border-primary aria-pressed:text-primary",
        ghost: "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
        destructive: "border-transparent bg-destructive text-primary-foreground hover:bg-[color-mix(in_srgb,var(--destructive)_90%,var(--foreground))]",
      },
      size: { default: "px-3", icon: "w-9 px-0 pointer-coarse:w-11" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export type ButtonStyle = VariantProps<typeof buttonVariants>;

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ...props
}: ComponentProps<"button"> & ButtonStyle & { asChild?: boolean }) {
  const classes = cn(buttonVariants({ variant, size }), className);
  return asChild ? (
    <Slot.Root data-slot="button" className={classes} {...props} />
  ) : (
    <button data-slot="button" type={type} className={classes} {...props} />
  );
}
