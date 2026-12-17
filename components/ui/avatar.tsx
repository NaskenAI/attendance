"use client";

import { cn } from "cn";
import { Avatar as AvatarPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

export function Avatar({ className, ...props }: ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn("inline-flex size-6 shrink-0 overflow-hidden rounded-full border select-none", className)}
      {...props}
    />
  );
}

export function AvatarFallback({ className, ...props }: ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "flex size-full items-center justify-center bg-muted text-2xs font-medium text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
