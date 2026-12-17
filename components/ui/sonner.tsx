"use client";

import { CircleCheckIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { Toaster as Sonner, toast } from "sonner";

/** The colours come from the page's own tokens, so toasts follow the theme without being told which it is. */
export function Toaster() {
  return (
    <Sonner
      theme="light"
      // At the bottom of a phone it would cover the button that was just used.
      position="top-center"
      icons={{ success: <CircleCheckIcon className="size-4 text-primary" /> }}
      style={
        {
          fontFamily: "inherit",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "8px",
        } as CSSProperties
      }
      toastOptions={{ className: "text-sm! font-normal! shadow-float!" }}
    />
  );
}

/** Says that something worked. The id stops the same message from stacking up. */
export const notify = (message: string) => toast.success(message, { id: message });
