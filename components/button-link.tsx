import { cn } from "cn";
import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonVariants, type ButtonStyle } from "@/components/ui/button";

/** A link that looks like a button. */
export function ButtonLink({ variant = "outline", size, className, ...props }: ComponentProps<typeof Link> & ButtonStyle) {
  return <Link data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
