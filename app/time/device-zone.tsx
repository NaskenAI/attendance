"use client";

import { useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { notifyProblem } from "@/components/ui/sonner";
import { zoneName } from "@/lib/dates";
import { currentTimeZoneName } from "@/lib/timezones";
import { setTimeZone } from "./actions";

const never = () => () => {};

/** Offers the device's timezone to someone who is travelling. Nothing changes by itself. */
export function DeviceZone({ timezone }: { timezone: string }) {
  const device = useSyncExternalStore(
    never,
    () => currentTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone),
    () => timezone,
  );
  const [pending, startTransition] = useTransition();
  if (device === timezone) return null;
  return (
    <p className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2">
      This device is set to {zoneName(device)}.
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const { error } = await setTimeZone(device);
            if (error) notifyProblem(error);
          })
        }
      >
        Use {zoneName(device)}
      </Button>
    </p>
  );
}
