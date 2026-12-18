import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { MemberShell } from "@/components/member-shell";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { getAttention } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDate, formatDay } from "@/lib/dates";
import { isReportEmailReady } from "@/lib/report-emails";
import { createClient } from "@/lib/supabase/server";
import { AttentionForm } from "./attention-form";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Email settings" };

export default async function EmailSettingsPage() {
  const profile = await requireMember();
  // A tech lead gets the same emails about their project as an admin.
  const isAdmin = profile.role !== "employee" || profile.lead !== null;
  const attention = await getAttention();
  const supabase = await createClient();
  const { data, error } = await supabase.from("email_settings").select("digests, submissions").maybeSingle();
  if (error) throw new Error("Could not load your email settings", { cause: error });

  return (
    <MemberShell profile={profile}>
      <div className="max-w-2xl space-y-6">
        <PageHeader title="Email settings" description={`Emails go to ${profile.email}.`} />
        {isAdmin && !isReportEmailReady() && (
          <Status tone="warn">Email isn&apos;t set up, so nothing is sent yet</Status>
        )}
        <SettingsForm digests={data?.digests ?? true} submissions={data?.submissions ?? false} isAdmin={isAdmin} />
        <section aria-labelledby="tips-and-summary" className="space-y-3 border-t pt-6">
          <h2 id="tips-and-summary" className="text-base font-medium">
            Tips and morning summary
          </h2>
          <AttentionForm showTips={attention.show_tips} morningEmail={attention.morning_email} />
        </section>
        <p className="text-xs text-muted-foreground">
          {isAdmin
            ? "The digest comes once a week for each project, after its reports are due. Reminders to employees are set for each project, in its settings."
            : "The digest comes once a week if your project shares reports with the team. Reminders before a report is due are set by a manager for the whole project."}
        </p>
        {isAdmin && <Problems />}
      </div>
    </MemberShell>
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
