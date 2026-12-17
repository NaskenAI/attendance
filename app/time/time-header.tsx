import { Tabs } from "@/components/tabs";
import { PageHeader } from "@/components/page-header";
import { zoneName } from "@/lib/dates";
import type { Clock } from "@/lib/time";
import { AddTime } from "./entry-actions";
import { DeviceZone } from "./device-zone";

const tabs = [
  { key: "summary", href: "/time", label: "Summary" },
  { key: "entries", href: "/time/entries", label: "Entries" },
  { key: "shared", href: "/time/shared", label: "Shared with me" },
  { key: "settings", href: "/time/settings", label: "Settings" },
] as const;

/** The top of every page under My time. The range goes along from tab to tab. */
export function TimeHeader({ current, clock, query = "" }: { current: (typeof tabs)[number]["key"]; clock: Clock; query?: string }) {
  return (
    <>
      <PageHeader
        title="My time"
        description={`Breaks never count as work. Days and times are in ${zoneName(clock.timezone)}.`}
        actions={<AddTime clock={clock} />}
      />
      <DeviceZone timezone={clock.timezone} />
      <Tabs
        label="My time"
        tabs={tabs.map(({ key, href, label }) => ({ href: key === "settings" ? href : `${href}${query}`, label, current: key === current }))}
      />
    </>
  );
}
