"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/sonner";
import { markCaughtUp } from "../work/actions";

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

/** A range of days instead of "since I last caught up". */
export function RangePicker({ from, to }: { from?: string; to?: string }) {
  const router = useRouter();
  const [range, setRange] = useState({ from: from ?? "", to: to ?? "" });
  const show = () => router.push(`/catch-up?${new URLSearchParams(Object.entries(range).filter(([, value]) => value))}`);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-44">
        <Field help="The first day to show." name="from" id="catch-from" label="From" type="date" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} />
      </div>
      <div className="w-44">
        <Field help="The last day to show." name="to" id="catch-to" label="To" type="date" value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} />
      </div>
      <Button variant="outline" onClick={show}>
        Show
      </Button>
      {(from || to) && (
        <Button variant="outline" onClick={() => router.push("/catch-up")}>
          Since I last caught up
        </Button>
      )}
    </div>
  );
}
