import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Person } from "@/components/person";
import { Status, type StatusTone } from "@/components/status";
import { accessLevels } from "@/lib/access-levels";
import { requireSuperAdmin, type Role } from "@/lib/auth";
import { APP_TIME_ZONE, formatDate, formatDay, todayIn } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { countWaitingByKind } from "@/lib/waiting";
import { AdminTabs } from "./admin-tabs";
import { Decisions, type Decision } from "./decision-form";
import { MarkAsLeft } from "../leavers/mark-as-left";
import { RestoreLeaver } from "../leavers/restore-leaver";
import { MakeEmployee } from "./make-employee";
import { AddManager } from "./add-manager";
import { InviteActions } from "./invite-actions";
import { getPendingInvites, isInviteEmailReady, linkAddress, type PendingInvite } from "@/lib/manager-invites";
import { signInInstructions } from "@/lib/sign-in-instructions";

export const metadata: Metadata = { title: "Managers" };

const tabs = {
  pending: { roles: ["pending"], empty: "No requests are waiting" },
  current: { roles: ["super_admin", "admin"], empty: "No managers yet" },
  left: { roles: ["admin"], empty: "No manager has left" },
  removed: { roles: ["rejected", "revoked"], empty: "Nobody has been rejected or revoked" },
} satisfies Record<string, { roles: Role[]; empty: string }>;

const optionsFor: Record<Role, Decision[]> = {
  super_admin: [],
  admin: ["revoke"],
  employee: [],
  pending: ["approve", "reject"],
  rejected: ["approve"],
  revoked: ["restore"],
};

const statuses: Record<Role, { label: string; tone: StatusTone }> = {
  super_admin: { label: "Owner, permanent", tone: "good" },
  admin: { label: "Manager", tone: "good" },
  employee: { label: "Employee", tone: "neutral" },
  pending: { label: "Waiting", tone: "warn" },
  rejected: { label: "Rejected", tone: "neutral" },
  revoked: { label: "Revoked", tone: "neutral" },
};

const descriptions: Record<keyof typeof tabs, string> = {
  pending: "People asking to be managers. Only you can approve them.",
  current: "Managers see and change only the projects you give them.",
  left: "Managers who have left. Their history is kept.",
  removed: "Requests you rejected and managers you revoked. You can still approve or restore them.",
};

export default async function AdminsPage({ searchParams }: PageProps<"/managers">) {
  const { role } = await requireSuperAdmin();
  const { tab } = await searchParams;
  // Without a list named, open the one where someone waits, or the managers.
  if (tab === undefined) {
    const waiting = await countWaitingByKind(role);
    if (waiting.managers === 0) redirect(waiting.employees > 0 ? "/managers/requests" : "/managers?tab=current");
  }
  const selected = typeof tab === "string" && Object.hasOwn(tabs, tab) ? (tab as keyof typeof tabs) : "pending";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, organisation, request_reason, role, created_at, decided_at, left_on, employee_requests(status), leaver_notes(note)")
    .in("role", tabs[selected].roles)
    .order("created_at");
  if (error) throw new Error("Could not load managers", { cause: error });
  // Someone asking to be added as an employee is not asking to be an admin.
  const today = todayIn(APP_TIME_ZONE);
  const gone = (lastDay: string | null) => lastDay !== null && lastDay < today;
  const people = data.filter(
    ({ employee_requests, left_on }) => employee_requests?.status !== "open" && (selected === "left" ? left_on !== null && gone(left_on) : !gone(left_on)),
  );

  const details = selected === "current" ? await loadEmployeeDetails(people) : null;
  const [invites, address] = selected === "current" ? await Promise.all([getPendingInvites(), linkAddress()]) : [[], ""];

  const decided = selected !== "pending";
  return (
    <>
      <PageHeader
        help="managers"
        title="People"
        description={descriptions[selected]}
        actions={details && <AddManager projects={details.projects} emailReady={isInviteEmailReady()} />}
      />
      <AdminTabs role={role} current={selected} />
      {details && invites.length > 0 && <PendingInvites invites={invites} projects={details.projects} address={address} />}
      {people.length === 0 ? (
        <EmptyState icon={ShieldCheck} text={tabs[selected].empty} />
      ) : (
        <DataTable
          caption={
            selected === "pending" ? "Pending requests" : selected === "current" ? "Current managers" : selected === "left" ? "Managers who left" : "Rejected and revoked"
          }
          columns={[
            { label: "Name", sort: "asc" },
            { label: "Status" },
            { label: "Organisation", sort: "asc" },
            { label: selected === "left" ? "Private note" : "Reason", wide: true },
            { label: "Requested", sort: "desc" },
            ...(decided ? [{ label: "Decided", sort: "desc" as const }] : []),
            { label: "Decision", hideLabel: true, wide: true },
          ]}
          rows={people.map((person) => {
            const { label, tone } = person.left_on
              ? { label: gone(person.left_on) ? `Left on ${formatDay(person.left_on)}` : `Leaving after ${formatDay(person.left_on)}`, tone: "neutral" as const }
              : statuses[person.role];
            const options = selected === "left" ? [] : optionsFor[person.role];
            const name = person.full_name ?? person.email;
            return {
              key: person.id,
              values: [
                person.full_name ?? person.email,
                null,
                person.organisation,
                null,
                person.created_at,
                ...(decided ? [person.decided_at] : []),
              ],
              cells: [
                <Person key="name" name={person.full_name ?? person.email}>
                  <span className="font-medium">{person.full_name ?? "No name given"}</span>
                  <span className="block text-xs text-muted-foreground">{person.email}</span>
                </Person>,
                <Status key="status" tone={tone}>
                  {label}
                </Status>,
                person.organisation ?? <span className="text-muted-foreground">Not given</span>,
                (selected === "left" ? person.leaver_notes?.note : person.request_reason) ?? <span className="text-muted-foreground">Not given</span>,
                formatDate(person.created_at, APP_TIME_ZONE),
                ...(decided ? [person.decided_at && formatDate(person.decided_at, APP_TIME_ZONE)] : []),
                selected === "left" ? (
                  <RestoreLeaver key="restore" kind="manager" id={person.id} name={name} />
                ) : options.length > 0 ? (
                  <Decisions key="decide" id={person.id} email={person.email} options={options}>
                    {person.role === "admin" && !person.left_on && (
                      <MarkAsLeft kind="manager" id={person.id} name={name} earliest={person.created_at.slice(0, 10)} today={today} />
                    )}
                    {details && (
                      <MakeEmployee
                        id={person.id}
                        name={person.full_name}
                        email={person.email}
                        projects={details.projects}
                        access={details.accessOf(person.id)}
                        before={details.recordsOf(person.email)}
                      />
                    )}
                  </Decisions>
                ) : null,
              ],
            };
          })}
        />
      )}
    </>
  );
}

/** What making an admin an employee needs: where they could go, what they would lose, and where they were before. */
async function loadEmployeeDetails(people: { id: string; email: string }[]) {
  const supabase = await createClient();
  const [projects, access, records] = await Promise.all([
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
    supabase
      .from("profiles")
      .select("id, access:project_access!project_access_profile_id_fkey(level, project:projects!inner(name))")
      .eq("role", "admin"),
    // A few at a time, because the emails are part of the request's address.
    Promise.all(
      Array.from({ length: Math.ceil(people.length / 50) }, (_, n) =>
        supabase
          .from("employees")
          .select("email, project:projects!inner(name)")
          .in("email", people.slice(n * 50, (n + 1) * 50).map(({ email }) => email))
          .eq("project.archived", false),
      ),
    ),
  ]);
  const error = projects.error ?? access.error ?? records.find((part) => part.error)?.error;
  if (error || !projects.data || !access.data) throw new Error("Could not load project access", { cause: error });
  const before = records.flatMap(({ data }) => data ?? []);
  return {
    projects: projects.data,
    accessOf: (id: string) =>
      (access.data.find((person) => person.id === id)?.access ?? []).map(({ level, project }) => `${accessLevels[level]} on ${project.name}`).toSorted(),
    recordsOf: (email: string) => [...new Set(before.filter((record) => record.email === email).map(({ project }) => project.name))],
  };
}

/** Invites not used yet: who, with what access, from whom and when, and what can be done. */
function PendingInvites({ invites, projects, address }: { invites: PendingInvite[]; projects: { id: string; name: string }[]; address: string }) {
  const now = new Date().toISOString();
  return (
    <section className="space-y-3">
      <h2 className="text-base font-medium">Invited, not signed in yet</h2>
      <DataTable
        caption="Pending invites"
        columns={[
          { label: "Name", sort: "asc" },
          { label: "Access", wide: true },
          { label: "Invited", sort: "desc" },
          { label: "Expires", sort: "asc" },
          { label: "Actions", hideLabel: true, wide: true },
        ]}
        rows={invites.map((invite) => {
          const expired = invite.expires_at <= now;
          return {
            key: invite.id,
            values: [invite.full_name, null, invite.invited_at, invite.expires_at, null],
            cells: [
              <Person key="name" name={invite.full_name}>
                <span className="font-medium">{invite.full_name}</span>
                <span className="block text-xs text-muted-foreground">{invite.email}</span>
              </Person>,
              invite.access.length > 0 ? (
                invite.access.map(({ project, level }) => `${accessLevels[level]} on ${project}`).join(", ")
              ) : (
                <span className="text-muted-foreground">No projects yet</span>
              ),
              <span key="invited">
                {formatDate(invite.invited_at, APP_TIME_ZONE)}
                {invite.invited_by && <span className="block text-xs text-muted-foreground">by {invite.invited_by}</span>}
              </span>,
              expired ? (
                <Status key="expires" tone="warn">
                  Expired {formatDate(invite.expires_at, APP_TIME_ZONE)}
                </Status>
              ) : (
                formatDate(invite.expires_at, APP_TIME_ZONE)
              ),
              <InviteActions
                key="actions"
                id={invite.id}
                email={invite.email}
                expired={expired}
                instructions={signInInstructions(address, invite.email)}
                projects={projects}
                access={Object.fromEntries(invite.access.map(({ project_id, level }) => [project_id, level]))}
              />,
            ],
          };
        })}
      />
    </section>
  );
}
