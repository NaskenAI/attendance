"use client";

import { cn } from "cn";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({ className, ...props }: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={4}
        className={cn("z-50 max-w-xs rounded-md bg-foreground px-2 py-1 text-xs text-background", className)}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}
