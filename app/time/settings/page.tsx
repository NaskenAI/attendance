import type { Metadata } from "next";
import { SharingForm } from "@/components/sharing-form";
import { requireMember } from "@/lib/auth";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getClock, getLabels, getTimeSettings } from "@/lib/time-data";
import { timeZoneNames } from "@/lib/timezones";
import { TimeHeader } from "../time-header";
import { Labels, TimeSettingsForm } from "./forms";

export const metadata: Metadata = { title: "Time settings" };

export default async function TimeSettingsPage() {
  const profile = await requireMember();
  const [clock, settings, sharing, labels, people] = await Promise.all([getClock(), getTimeSettings(), getSharing("time"), getLabels(), getPeopleToShareWith()]);
  return (
    <>
      <TimeHeader current="settings" clock={clock} />
      <div className="max-w-xl space-y-8">
        <section className="space-y-3">
          <h2 className="text-base font-medium">Timezone and targets</h2>
          <TimeSettingsForm timezone={clock.timezone} timeZones={timeZoneNames()} daily={settings.daily} weekly={settings.weekly} />
        </section>
        <section className="space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Sharing</h2>
          <p className="text-muted-foreground">
            The owner, and a project&apos;s managers and tech lead, always see time on that project. This decides who else sees it, and who sees time
            on your labels. It also applies to earlier time, except entries you gave a setting of their own. Breaks and the names of
            your labels are never shown to anyone.
          </p>
          <SharingForm kind="time" people={people} hasTeam={profile.role === "employee"} initial={sharing} />
        </section>
        <section className="space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Labels</h2>
          <p className="text-muted-foreground">For time that isn&apos;t on a project. Only you see them.</p>
          <Labels labels={labels} />
        </section>
      </div>
    </>
  );
}
