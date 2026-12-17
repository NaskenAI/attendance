import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { AdminMenu, EmployeeMenu } from "@/components/menus";
import { requireMember } from "@/lib/auth";
import { formatDate, formatDay } from "@/lib/dates";
import { isReportEmailReady } from "@/lib/report-emails";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Email settings" };

export default async function EmailSettingsPage() {
  const profile = await requireMember();
  const isAdmin = profile.role !== "employee";
  const supabase = await createClient();
  const { data, error } = await supabase.from("email_settings").select("digests, submissions").maybeSingle();
  if (error) throw new Error("Could not load your email settings", { cause: error });

  return (
    <AppShell menu={isAdmin ? <AdminMenu superAdmin={profile.role === "super_admin"} /> : <EmployeeMenu />}>
      <div className="max-w-xl space-y-5">
        <h1 className="text-2xl font-bold">Email settings</h1>
        {isAdmin && !isReportEmailReady() && (
          <p className="rounded-lg border border-line bg-surface p-3">Email isn&apos;t set up, so nothing is sent yet.</p>
        )}
        <p className="break-words text-muted">Emails go to {profile.email}.</p>
        <SettingsForm digests={data?.digests ?? true} submissions={data?.submissions ?? false} isAdmin={isAdmin} />
        <p className="text-sm text-muted">
          {isAdmin
            ? "The digest comes once a week for each project, after its reports are due. Reminders to employees are set for each project under Projects."
            : "The digest comes once a week if your project shares reports with the team. Reminders before a report is due are set by an admin for the whole project."}
        </p>
        {isAdmin && <Problems />}
      </div>
    </AppShell>
  );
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
    <section className="space-y-2 border-t border-line pt-5">
      <h2 className="text-lg font-semibold">Emails with problems</h2>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {data.map((email) => (
          <li key={email.id} className="px-4 py-3 break-words">
            <p>
              {email.recipient} · {email.project.name}, week of {formatDay(email.week_start)}
            </p>
            <p className="text-sm text-muted">
              {email.started_at && `${formatDate(email.started_at, email.project.timezone)}: `}
              {email.error}.{" "}
              {email.status === "sending"
                ? "It may have arrived, so it is not sent again."
                : email.attempts < 5
                  ? "It is tried again each day for a week."
                  : "It was tried five times."}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
