import { LockIcon } from "lucide-react";
import { Tabs } from "@/components/tabs";
import { PageHeader } from "@/components/page-header";
import { zoneName } from "@/lib/dates";
import type { Clock } from "@/lib/time";
import { AddTime } from "./entry-actions";

const tabs = [
  { key: "summary", href: "/time", label: "Summary" },
  { key: "entries", href: "/time/entries", label: "Entries" },
  { key: "shared", href: "/time/shared", label: "Shared with me" },
] as const;

/** The top of every page under My time. The range goes along from tab to tab. */
export function TimeHeader({ current, clock, query = "" }: { current: (typeof tabs)[number]["key"]; clock: Clock; query?: string }) {
  return (
    <>
      <PageHeader help="myTime"
        title="My time"
        label={
          <>
            <LockIcon aria-hidden="true" className="size-3" />
            Private
          </>
        }
        description={`Only you can see your time. Nobody else in Nasken AI can, not even your manager, unless you share it. Breaks never count as work. Days and times are in ${zoneName(clock.timezone)}.`}
        actions={<AddTime clock={clock} />}
      />
      <Tabs
        label="My time"
        tabs={tabs.map(({ key, href, label }) => ({ href: `${href}${query}`, label, current: key === current }))}
      />
    </>
  );
}
