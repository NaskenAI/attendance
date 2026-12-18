"use client";

import { Lightbulb } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { dismissTip } from "@/app/attention/actions";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";

/** One dismissible tip at the top of a page, on a person's first visits. Dismissing it is remembered for them. */
export function PageTipBox({ id, text, learnMore }: { id: string; text: string; learnMore: string }) {
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();
  if (hidden) return null;
  return (
    <aside aria-label="Tip" className="flex flex-wrap items-start gap-3 rounded-md border bg-card p-3">
      <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1">
        {text}{" "}
        <Link className="link" href={learnMore}>
          Learn more
        </Link>
      </p>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const { message } = await dismissTip(id);
            if (message) notify(message);
            else setHidden(true);
          })
        }
      >
        Hide this tip
      </Button>
    </aside>
  );
}
