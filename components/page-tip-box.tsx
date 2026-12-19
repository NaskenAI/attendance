"use client";

import { Lightbulb, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { dismissTip } from "@/app/attention/actions";
import { IconButton } from "@/components/icon-button";
import { notify } from "@/components/ui/sonner";

/** One dismissible line under a page's header, on a person's first visits. Dismissing it is remembered for them. */
export function PageTipBox({ id, text, learnMore }: { id: string; text: string; learnMore: string }) {
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();
  if (hidden) return null;
  return (
    <aside aria-label="Tip" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Lightbulb aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1">
        {text}{" "}
        <Link className="link" href={learnMore}>
          Learn more
        </Link>
      </p>
      <IconButton
        icon={X}
        label="Hide this tip"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const { message } = await dismissTip(id);
            if (message) notify(message);
            else setHidden(true);
          })
        }
      />
    </aside>
  );
}
