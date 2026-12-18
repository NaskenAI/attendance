"use client";

import { useState, useTransition } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { notify } from "@/components/ui/sonner";
import { formatDate } from "@/lib/dates";
import { makeCalendarLink, stopCalendarLink } from "./actions";

/** The private link that Google Calendar, Outlook or a phone can subscribe to. */
export function Subscribe({ made, timezone }: { made: string | null; timezone: string }) {
  const [link, setLink] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<{ link?: string; message?: string }>, done: string) =>
    startTransition(async () => {
      const { link: next, message } = await action();
      setProblem(message);
      if (message) return;
      setLink(next);
      notify(done);
    });
  async function copy() {
    try {
      await navigator.clipboard.writeText(link!);
      notify("Link copied");
    } catch {
      setProblem("The link could not be copied. Select it and copy it by hand.");
    }
  }
  return (
    // The link is forgotten when the dialog closes, because it can't be shown again.
    <Dialog onOpenChange={() => (setLink(undefined), setProblem(undefined))}>
      <DialogTrigger asChild>
        <Button variant="outline">Subscribe</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>See this calendar elsewhere</DialogTitle>
        <DialogDescription>
          A private link for Google Calendar, Outlook or your phone. It has your own events, your to-do dates and your projects&apos; meetings, and not what others share with you.
        </DialogDescription>
        <p>Anyone with the link can read all of that without signing in. Don&apos;t share it. If someone else gets it, make a new one.</p>
        {link ? (
          <div className="space-y-3">
            <Field help="Paste this into another calendar app. Anyone with the link can see your events, so keep it private." name="calendar-link" label="Your link" readOnly value={link} onFocus={({ target }) => target.select()} hint="Copy it now. It can't be shown again." />
            <p className="text-muted-foreground">
              In Google Calendar, choose Other calendars, then From URL. In Outlook, choose Add calendar, then Subscribe from web. They can take some hours to show changes.
            </p>
          </div>
        ) : (
          made && <p className="text-muted-foreground">You have a link, made on {formatDate(made, timezone)}. A new link ends that one.</p>
        )}
        <p aria-live="polite" className="text-destructive empty:hidden">
          {problem}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {(made || link) && (
            <Button variant="outline" disabled={pending} onClick={() => run(stopCalendarLink, "Link turned off")}>
              Turn off link
            </Button>
          )}
          {link ? (
            <Button onClick={copy}>Copy link</Button>
          ) : (
            <Button disabled={pending} onClick={() => run(makeCalendarLink, "Link made")}>
              {made ? "Get a new link" : "Get a link"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
