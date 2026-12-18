"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { markCaughtUp } from "@/app/work/actions";

export function CaughtUp() {
  const [pending, start] = useTransition();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const { message } = await markCaughtUp();
          notify(message ?? "Marked as caught up");
        })
      }
    >
      {pending ? "Saving…" : "Mark as caught up"}
    </Button>
  );
}
