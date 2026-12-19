"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dismissTip } from "@/app/attention/actions";
import { setTimeZone } from "@/app/time/actions";
import { Button } from "@/components/ui/button";
import { zoneName } from "@/lib/dates";
import { currentTimeZoneName } from "@/lib/timezones";

const browserZone = () => currentTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone);
const never = () => () => {};

/**
 * The first time someone signs in, their display time zone is set from the browser and saved.
 * Someone who already had Kolkata saved while their browser is elsewhere is asked once whether to switch.
 */
/** `shown` is the zone this page's times are in: the project's or India's while none is saved. */
export function TimeZonePrompt({ saved, shown, ask }: { saved: string | null; shown: string; ask: boolean }) {
  const router = useRouter();
  const browser = useSyncExternalStore(never, browserZone, () => null);
  const done = useRef(false);
  const [answered, setAnswered] = useState(false);

  useEffect(() => {
    if (saved !== null || !browser || done.current) return;
    done.current = true;
    // A plain request, not a server action, so that a link pressed meanwhile is never held up.
    void fetch("/api/time-zone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timezone: browser }) }).then(
      ({ ok }) => {
        if (ok && browser !== shown) router.refresh();
      },
      () => {},
    );
  }, [saved, browser, shown, router]);

  if (!ask || answered || !browser || saved === null || browser === saved) return null;
  const answer = async (switching: boolean) => {
    setAnswered(true);
    if (switching) await setTimeZone(browser);
    await dismissTip("time-zone");
  };
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 md:px-8 print:hidden">
      <p className="min-w-0">
        Times are shown in {zoneName(saved)}, but this device is in {zoneName(browser)}. Show times in {zoneName(browser)}?
      </p>
      <div className="flex gap-2">
        <Button onClick={() => answer(true)}>
          Switch
        </Button>
        <Button variant="ghost" onClick={() => answer(false)}>
          Keep {zoneName(saved)}
        </Button>
      </div>
    </div>
  );
}
