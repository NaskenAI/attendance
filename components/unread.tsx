"use client";

import { useTransition, type ReactNode } from "react";
import { markAllRead } from "@/app/attention/actions";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import type { ReadKind } from "@/lib/attention-state";

/** An unread row's text: bold, with a small dot and "Unread" for screen readers. */
export function Unread({ unread, children }: { unread: boolean; children: ReactNode }) {
  if (!unread) return <>{children}</>;
  return (
    <span className="font-semibold text-foreground">
      <span aria-hidden="true" className="mr-1.5 inline-block size-[7px] rounded-full bg-primary align-middle" />
      <span className="sr-only">Unread: </span>
      {children}
    </span>
  );
}

/** Marks every row of a list as read. Hidden when none is unread. */
export function MarkAllRead({ kind, ids }: { kind: ReadKind; ids: string[] }) {
  const [pending, start] = useTransition();
  if (ids.length === 0) return null;
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          notify((await markAllRead(kind, ids)).message ?? "Marked as read");
        })
      }
    >
      {pending ? "Marking…" : "Mark all as read"}
    </Button>
  );
}
