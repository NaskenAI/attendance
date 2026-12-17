"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";

type Props = {
  /** The button that asks. Leave it out when `open` is set from outside. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The action as a question. */
  title: string;
  /** What will happen. */
  description: string;
  confirmLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  /** Shown as a toast when it worked. */
  done?: string;
  action: () => Promise<{ error?: string; message?: string } | void> | void;
};

/** Asks before something that is hard to undo. It stays open if the action fails, and says why. */
export function ConfirmDialog(props: Props) {
  const { trigger, title, description, confirmLabel, pendingLabel, destructive, done, action } = props;
  const [ownOpen, setOwnOpen] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  const open = props.open ?? ownOpen;
  const setOpen = (next: boolean) => {
    setProblem(undefined);
    setOwnOpen(next);
    props.onOpenChange?.(next);
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        <p aria-live="polite" className="text-destructive empty:hidden">
          {problem}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await action();
                const failed = result?.error ?? result?.message;
                if (failed) return setProblem(failed);
                if (done) notify(done);
                setOpen(false);
              })
            }
          >
            {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
