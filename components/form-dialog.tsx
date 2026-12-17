"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { notify } from "@/components/ui/sonner";
import type { FormState } from "@/lib/forms";

type Props = {
  trigger?: ReactNode;
  title: string;
  description?: string;
  /** The form, given a way to close the dialog. It is made afresh each time the dialog opens. */
  children: (close: () => void) => ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** A form in a dialog. */
export function FormDialog({ trigger, title, description, children, ...control }: Props) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = control.open ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    control.onOpenChange?.(next);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent {...(description ? {} : { "aria-describedby": undefined })}>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}

/** Opens a dialog from the address, such as "?add=link", so that a link on another page can open it too. */
export function useDialogParam(name: string, value: string) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return {
    open: params.get(name) === value,
    onOpenChange(open: boolean) {
      const next = new URLSearchParams(params);
      if (open) next.set(name, value);
      else next.delete(name);
      router.replace(next.size > 0 ? `${pathname}?${next}` : pathname, { scroll: false });
    },
  };
}

/** Wraps a form's action: when it works, says so and calls `onDone`. */
export function thenDone<Field extends string>(
  action: (previous: FormState<Field>, formData: FormData) => Promise<FormState<Field>>,
  onDone: () => void,
  /** For an action that has no message of its own. */
  done?: string,
) {
  return async (previous: FormState<Field>, formData: FormData) => {
    const next = await action(previous, formData);
    if (!next.errors && !next.message) {
      const message = next.saved ?? done;
      if (message) notify(message);
      onDone();
    }
    return next;
  };
}
