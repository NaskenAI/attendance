import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RetentionForm } from "@/app/(app)/leavers/retention-form";
import { GitHubResultMessage } from "@/components/connect-first";
import { DataTable } from "@/components/data-table";
import { GitHubConnection } from "@/components/github-connection";
import { PageHeader } from "@/components/page-header";
import { PrivacyNotice } from "@/components/privacy-notice";
import { SharingForm } from "@/components/sharing-form";
import { getMyAccount } from "@/lib/my-account";
import { Status } from "@/components/status";
import { getAttention } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDate, formatDay } from "@/lib/dates";
import { isGitHubReady } from "@/lib/github";
import { githubMessage } from "@/lib/github-return";
import { isReportEmailReady } from "@/lib/report-emails";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { createClient } from "@/lib/database/server";
import { isTeamEmailReady } from "@/lib/team-email";
import { getTheme } from "@/lib/theme-cookie";
import { getClock, getLabels, getTimeSettings } from "@/lib/time-data";
import { timeZoneNames } from "@/lib/timezones";
import { SettingsForm } from "./email-form";
import { MorningForm, TargetsForm, ThemeForm, TimeZoneForm, TipsForm } from "./forms";
import { Labels } from "./labels";

export const metadata: Metadata = { title: "Settings" };

const roleNames = { super_admin: "Owner", admin: "Manager", employee: "Employee" } as Record<string, string>;

/** Everything a person sets for themselves, in one place. The Owner also sets a few things for the organisation. */
export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const profile = await requireMember();
  const { github } = await searchParams;
  const owner = profile.role === "super_admin";
  // A tech lead gets the same emails about their project as a manager.
  const isAdmin = profile.role !== "employee" || profile.lead !== null;
  const hasTeam = profile.role === "employee";
  const supabase = await createClient();
  const [attention, clock, targets, labels, theme, people, toDos, events, time, email] = await Promise.all([
    getAttention(),
    getClock(),
    getTimeSettings(),
    getLabels(),
    getTheme(),
    getPeopleToShareWith(),
    getSharing("to_do"),
    getSharing("event"),
    getSharing("time"),
    supabase.from("email_settings").select("digests, submissions").maybeSingle(),
  ]);
  if (email.error) throw new Error("Could not load your email settings", { cause: email.error });
  const sections = [
    ["profile", "Profile and time zone"],
    ["notifications", "Notifications"],
    ["display", "Display"],
    ["time-tracking", "Time tracking"],
    ["sharing", "Sharing"],
    ...(hasTeam ? [["connected-accounts", "Connected accounts"]] : []),
    ["privacy", "Privacy"],
    ...(owner ? [["organisation", "Organisation"]] : []),
  ];

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader help="settings" title="Settings" />
      <nav aria-label="Settings sections" className="flex flex-wrap gap-x-4 gap-y-1">
        {sections.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="link inline-flex min-h-9 items-center">
            {label}
          </a>
        ))}
      </nav>

      <Section id="profile" title="Profile and time zone">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="min-w-0 break-words">{profile.full_name ?? profile.email}</dd>
          <dt className="text-muted-foreground">Email</dt>
          <dd className="min-w-0 break-words">{profile.email}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>{profile.lead ? "Tech lead" : roleNames[profile.role]}</dd>
        </dl>
        <TimeZoneForm timezone={clock.timezone} timeZones={timeZoneNames()} />
      </Section>

      <Section id="notifications" title="Notifications" description={`Emails go to ${profile.email}.`}>
        {isAdmin && !isReportEmailReady() && <Status tone="warn">Email isn&apos;t set up, so nothing is sent yet</Status>}
        <SettingsForm digests={email.data?.digests ?? true} submissions={email.data?.submissions ?? false} isAdmin={isAdmin} />
        <p className="text-xs text-muted-foreground">
          {isAdmin
            ? "The digest comes once a week for each project, after its reports are due. Reminders to employees are set for each project, in its settings."
            : "The digest comes once a week if your project shares reports with the team. Reminders before a report is due are set by a manager for the whole project."}
        </p>
        <MorningForm morningEmail={attention.morning_email} showTips={attention.show_tips} />
        {isAdmin && <Problems />}
      </Section>

      <Section id="display" title="Display">
        <ThemeForm theme={theme} />
        <TipsForm morningEmail={attention.morning_email} showTips={attention.show_tips} />
      </Section>

      <Section id="time-tracking" title="Time tracking" description="Targets show on My time. Labels are for time that isn't on a project; only you see them.">
        <TargetsForm daily={targets.daily} weekly={targets.weekly} />
        <h3 className="font-medium">Labels</h3>
        <Labels labels={labels} />
      </Section>

      <Section id="sharing" title="Sharing" description="Who else sees your to-dos, events and time. Each applies to every item without a setting of its own, also earlier ones. Others can only read them.">
        <Group id="sharing-to-dos" title="To-dos">
          <SharingForm kind="to_do" idPrefix="to-do-" people={people} hasTeam={hasTeam} initial={toDos} />
        </Group>
        <Group id="sharing-events" title="Calendar events">
          <SharingForm kind="event" idPrefix="event-" people={people} hasTeam={hasTeam} canBeBusy initial={events} />
        </Group>
        <Group id="sharing-time" title="Time">
          <p className="text-muted-foreground">
            Your time is private to you. Nobody else in Nasken AI sees it, not even your manager or the Owner, unless you share it here. Breaks
            and the names of your labels are never shown to anyone.
          </p>
          <SharingForm kind="time" idPrefix="time-" people={people} hasTeam={hasTeam} initial={time} time={{ project: hasTeam ? (await getMyAccount()).project_name : null }} />
        </Group>
      </Section>

      {hasTeam && (
        <Section id="connected-accounts" title="Connected accounts" description="Accounts elsewhere that count your work under your name.">
          <GitHubResultMessage message={githubMessage(github)} />
          <GitHubConnection back="/settings" nested empty="Your project has no GitHub repositories yet, so there is nothing to connect. A manager can add them." />
        </Section>
      )}

      <Section id="privacy" title="Privacy" description="What this app stores, why, and who can see it.">
        <PrivacyNotice nested />
      </Section>

      {owner && (
        <Section id="organisation" title="Organisation" description="Only you, as the Owner, see this part.">
          <h3 className="font-medium">Email and GitHub</h3>
          <ul className="space-y-1">
            <li>
              <Status tone={isReportEmailReady() ? "good" : "warn"}>{isReportEmailReady() ? "App emails are set up" : "App emails aren't set up"}</Status>
            </li>
            <li>
              <Status tone={isTeamEmailReady() ? "good" : "neutral"}>{isTeamEmailReady() ? "Team email is set up" : "Team email isn't set up"}</Status>
            </li>
            <li>
              <Status tone={isGitHubReady() ? "good" : "neutral"}>{isGitHubReady() ? "GitHub is connected" : "GitHub isn't connected"}</Status>
            </li>
          </ul>
          <h3 className="font-medium">Keep records of former employees</h3>
          <p className="text-muted-foreground">
            Former employees keep their history so that reports and letters stay right. You can have their personal details removed some years after they leave.
          </p>
          <RetentionForm years={await getRetentionYears()} />
          <h3 className="font-medium">Audit log</h3>
          <p>
            <Link className="link" href="/settings/audit">
              Open the audit log
            </Link>{" "}
            <span className="text-muted-foreground">to see who changed what, newest first.</span>
          </p>
        </Section>
      )}
    </div>
  );
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 space-y-4 border-t pt-6">
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-base font-medium">
          {title}
        </h2>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** One part of a section, named so that its form can be told from the others like it. */
function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id} className="space-y-3">
      <h3 id={id} className="font-medium">
        {title}
      </h3>
      {children}
    </div>
  );
}

async function getRetentionYears() {
  const { data, error } = await (await createClient()).from("retention_settings").select("years").maybeSingle();
  if (error) throw new Error("Could not load the retention setting", { cause: error });
  return data?.years ?? null;
}

/** Emails that did not go out, or may not have. */
async function Problems() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_log")
    .select("id, recipient, week_start, status, attempts, started_at, error, project:projects!inner(name, timezone)")
    .in("status", ["failed", "sending"])
    .not("error", "is", null)
    .order("started_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("Could not load the email log", { cause: error });
  if (data.length === 0) return null;
  return (
    <section className="space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">Emails with problems</h2>
      <DataTable
        caption="Emails with problems"
        columns={[{ label: "To" }, { label: "Project" }, { label: "Week of" }, { label: "Problem", wide: true }]}
        rows={data.map((email) => ({
          key: String(email.id),
          cells: [
            email.recipient,
            email.project.name,
            formatDay(email.week_start),
            <div key="problem">
              {email.started_at && `${formatDate(email.started_at, email.project.timezone)}: `}
              {email.error}.
              <span className="block text-xs text-muted-foreground">
                {email.status === "sending"
                  ? "It may have arrived, so it is not sent again."
                  : email.attempts < 5
                    ? "It is tried again each day for a week."
                    : "It was tried five times."}
              </span>
            </div>,
          ],
        }))}
      />
    </section>
  );
}
