import type { Metadata } from "next";
import Link from "next/link";
import { requireSuperAdmin, type Role } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { DecisionForm, type Decision } from "./decision-form";

export const metadata: Metadata = { title: "Admins" };

const tabs = {
  pending: { label: "Pending requests", roles: ["pending"], empty: "No requests are waiting." },
  current: { label: "Current admins", roles: ["super_admin", "admin"], empty: "No admins yet." },
  removed: { label: "Rejected and revoked", roles: ["rejected", "revoked"], empty: "Nobody has been rejected or revoked." },
} satisfies Record<string, { label: string; roles: Role[]; empty: string }>;

const optionsFor: Record<Role, Decision[]> = {
  super_admin: [],
  admin: ["revoke"],
  pending: ["approve", "reject"],
  rejected: ["approve"],
  revoked: ["restore"],
};

const roleLabels: Record<Role, string> = {
  super_admin: "Super admin (permanent)",
  admin: "Admin",
  pending: "Pending",
  rejected: "Rejected",
  revoked: "Revoked",
};

export default async function AdminsPage({ searchParams }: PageProps<"/admins">) {
  await requireSuperAdmin();
  const { tab } = await searchParams;
  const selected = typeof tab === "string" && Object.hasOwn(tabs, tab) ? (tab as keyof typeof tabs) : "pending";

  const supabase = await createClient();
  const { data: people, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, organisation, request_reason, role, created_at, decided_at")
    .in("role", tabs[selected].roles)
    .order("created_at");
  if (error) throw new Error("Could not load admins", { cause: error });

  return (
    <>
      <h1 className="text-2xl font-bold">Admins</h1>
      <nav aria-label="Admin lists" className="flex flex-wrap gap-2">
        {Object.entries(tabs).map(([key, { label }]) => (
          <Link
            key={key}
            href={`/admins?tab=${key}`}
            aria-current={key === selected ? "page" : undefined}
            className="flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 aria-[current=page]:border-accent aria-[current=page]:font-bold aria-[current=page]:underline"
          >
            {label}
          </Link>
        ))}
      </nav>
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
                <dd>{formatDate(person.created_at)}</dd>
                {person.decided_at && (
                  <>
                    <dt>Decided</dt>
                    <dd>{formatDate(person.decided_at)}</dd>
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
