import type { Metadata } from "next";
import { requireSuperAdmin, type Role } from "@/lib/auth";
import { APP_TIME_ZONE, formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { AdminTabs } from "./admin-tabs";
import { DecisionForm, type Decision } from "./decision-form";

export const metadata: Metadata = { title: "Admins" };

const tabs = {
  pending: { roles: ["pending"], empty: "No requests are waiting." },
  current: { roles: ["super_admin", "admin"], empty: "No admins yet." },
  removed: { roles: ["rejected", "revoked"], empty: "Nobody has been rejected or revoked." },
} satisfies Record<string, { roles: Role[]; empty: string }>;

const optionsFor: Record<Role, Decision[]> = {
  super_admin: [],
  admin: ["revoke"],
  employee: [],
  pending: ["approve", "reject"],
  rejected: ["approve"],
  revoked: ["restore"],
};

const roleLabels: Record<Role, string> = {
  super_admin: "Super admin (permanent)",
  admin: "Admin",
  employee: "Employee",
  pending: "Pending",
  rejected: "Rejected",
  revoked: "Revoked",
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

  return (
    <>
      <h1 className="text-2xl font-bold">Admins</h1>
      <AdminTabs current={selected} />
      {people.length === 0 ? (
        <p className="text-muted">{tabs[selected].empty}</p>
      ) : (
        <ul className="space-y-3">
          {people.map((person) => (
            <li key={person.id} className="space-y-3 rounded-lg border border-line bg-surface p-4">
              <div>
                <h2 className="font-semibold break-words">{person.full_name ?? "No name given"}</h2>
                <p className="text-muted break-words">{person.email}</p>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted">
                <dt>Status</dt>
                <dd>{roleLabels[person.role]}</dd>
                <dt>Organisation</dt>
                <dd>{person.organisation ?? "Not given"}</dd>
                <dt>Reason</dt>
                <dd>{person.request_reason ?? "Not given"}</dd>
                <dt>Requested</dt>
                <dd>{formatDate(person.created_at, APP_TIME_ZONE)}</dd>
                {person.decided_at && (
                  <>
                    <dt>Decided</dt>
                    <dd>{formatDate(person.decided_at, APP_TIME_ZONE)}</dd>
                  </>
                )}
              </dl>
              {optionsFor[person.role].length > 0 && (
                <DecisionForm id={person.id} email={person.email} options={optionsFor[person.role]} />
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
