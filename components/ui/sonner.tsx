"use client";

import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { Toaster as Sonner, toast } from "sonner";

/** The colours come from the page's own tokens, so toasts follow the theme without being told which it is. */
export function Toaster() {
  return (
    <Sonner
      theme="light"
      // At the bottom of a phone it would cover the button that was just used; below the top bar, it leaves the clock and bell free.
      position="top-center"
      offset={{ top: 64 }}
      mobileOffset={{ top: 56 }}
      icons={{
        success: <CircleCheckIcon className="size-4 text-primary" />,
        error: <CircleAlertIcon className="size-4 text-destructive" />,
      }}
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

/** Says that something did not work, when there is no form to say it beside. */
export const notifyProblem = (message: string) => toast.error(message, { id: message });

/** Says that something worked. The id stops the same message from stacking up. */
export const notify = (message: string) => toast.success(message, { id: message });
