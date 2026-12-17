import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Person } from "@/components/person";
import { Status, type StatusTone } from "@/components/status";
import { requireSuperAdmin, type Role } from "@/lib/auth";
import { APP_TIME_ZONE, formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { AdminTabs } from "./admin-tabs";
import { Decisions, type Decision } from "./decision-form";

export const metadata: Metadata = { title: "Admins" };

const tabs = {
  pending: { roles: ["pending"], empty: "No requests are waiting" },
  current: { roles: ["super_admin", "admin"], empty: "No admins yet" },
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
  super_admin: { label: "Super admin, permanent", tone: "good" },
  admin: { label: "Admin", tone: "good" },
  employee: { label: "Employee", tone: "neutral" },
  pending: { label: "Waiting", tone: "warn" },
  rejected: { label: "Rejected", tone: "neutral" },
  revoked: { label: "Revoked", tone: "neutral" },
};

export default async function AdminsPage({ searchParams }: PageProps<"/admins">) {
  await requireSuperAdmin();
  const { tab } = await searchParams;
  const selected = typeof tab === "string" && Object.hasOwn(tabs, tab) ? (tab as keyof typeof tabs) : "pending";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, organisation, request_reason, role, created_at, decided_at, employee_requests(status)")
    .in("role", tabs[selected].roles)
    .order("created_at");
  if (error) throw new Error("Could not load admins", { cause: error });
  // Someone asking to be added as an employee is not asking to be an admin.
  const people = data.filter(({ employee_requests }) => employee_requests?.status !== "open");

  const decided = selected !== "pending";
  return (
    <>
      <PageHeader title="Admins" description="Admins see and manage only the projects you give them. Only you can approve them." />
      <AdminTabs current={selected} />
      {people.length === 0 ? (
        <EmptyState icon={ShieldCheck} text={tabs[selected].empty} />
      ) : (
        <DataTable
          caption={selected === "pending" ? "Pending requests" : selected === "current" ? "Current admins" : "Rejected and revoked"}
          columns={[
            { label: "Name", sort: "asc" },
            { label: "Status" },
            { label: "Organisation", sort: "asc" },
            { label: "Reason", wide: true },
            { label: "Requested", sort: "desc" },
            ...(decided ? [{ label: "Decided", sort: "desc" as const }] : []),
            { label: "Decision", hideLabel: true, wide: true },
          ]}
          rows={people.map((person) => {
            const { label, tone } = statuses[person.role];
            const options = optionsFor[person.role];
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
                person.request_reason ?? <span className="text-muted-foreground">Not given</span>,
                formatDate(person.created_at, APP_TIME_ZONE),
                ...(decided ? [person.decided_at && formatDate(person.decided_at, APP_TIME_ZONE)] : []),
                options.length > 0 ? <Decisions key="decide" id={person.id} email={person.email} options={options} /> : null,
              ],
            };
          })}
        />
      )}
    </>
  );
}
