import { History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/button";
import { ButtonLink } from "@/components/button-link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Field, SelectField } from "@/components/field";
import { PageHeader } from "@/components/page-header";
import {
  actionLabel,
  asObject,
  auditActions,
  describeChanges,
  parseAuditFilters,
  startOfDayInIndia,
  type AuditFilters,
} from "@/lib/audit";
import { requireSuperAdmin } from "@/lib/auth";
import type { Tables } from "@/lib/database.types";
import { APP_TIME_ZONE, formatDateTime, zoneName } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 50;
type Entry = Tables<"audit_log">;

async function loadEntries({ actor, action, from, to, before }: AuditFilters) {
  const supabase = await createClient();
  let query = supabase.from("audit_log").select("*").order("id", { ascending: false });
  if (actor === "system") query = query.is("actor_id", null);
  else if (actor) query = query.eq("actor_id", actor);
  if (action) query = query.eq("action", action);
  if (from) query = query.gte("created_at", startOfDayInIndia(from));
  if (to) query = query.lt("created_at", startOfDayInIndia(to, 1));
  if (before) query = query.lt("id", before);
  // One extra row shows whether there is another page.
  const { data, error } = await query.limit(PAGE_SIZE + 1);
  if (error) throw new Error("Could not load the audit log", { cause: error });
  return { entries: data.slice(0, PAGE_SIZE), hasOlder: data.length > PAGE_SIZE };
}

/** Names for the ids on this page. Deleted records simply have no name. */
async function loadNames(entries: Entry[]) {
  const supabase = await createClient();
  const ids = (pick: (entry: Entry) => string | null) => [
    ...new Set(entries.map(pick).filter((id): id is string => id !== null)),
  ];
  const isMark = (entry: Entry) => entry.entity === "attendance";
  const [employees, meetings, projects] = await Promise.all([
    supabase.from("employees").select("id, full_name").in("id", ids((e) => (e.entity === "meeting" ? null : e.entity_id))),
    supabase
      .from("meetings")
      .select("id, name")
      .in("id", ids((e) => (isMark(e) ? e.related_id : e.entity === "meeting" ? e.entity_id : null))),
    supabase.from("projects").select("id, name").in("id", ids((e) => (isMark(e) ? null : e.related_id))),
  ]);
  if (employees.error || meetings.error || projects.error) {
    throw new Error("Could not load names for the audit log", {
      cause: employees.error ?? meetings.error ?? projects.error,
    });
  }
  return new Map<string, string>([
    ...employees.data.map(({ id, full_name }) => [id, full_name] as const),
    ...meetings.data.map(({ id, name }) => [id, name] as const),
    ...projects.data.map(({ id, name }) => [id, name] as const),
  ]);
}

export default async function AuditPage({ searchParams }: PageProps<"/managers/audit">) {
  await requireSuperAdmin();
  const filters = parseAuditFilters(await searchParams);
  const filtered = Boolean(filters.actor || filters.action || filters.from || filters.to);

  const supabase = await createClient();
  const [{ entries, hasOlder }, { data: people, error }] = await Promise.all([
    loadEntries(filters),
    supabase.from("profiles").select("id, email, role").order("email"),
  ]);
  if (error) throw new Error("Could not load managers", { cause: error });
  const names = await loadNames(entries);
  const emails = new Map(people.map(({ id, email }) => [id, email]));

  const subject = (entry: Entry) => {
    if (entry.entity === "profile") return emails.get(entry.entity_id) ?? "Deleted account";
    if (entry.entity === "meeting") return names.get(entry.entity_id) ?? "Deleted meeting";
    if (entry.entity === "file") return String(asObject(entry.after ?? entry.before)?.title);
    if (entry.entity === "time") return String(asObject(entry.after)?.person ?? "Their own entry");
    const recorded = asObject(entry.after)?.full_name ?? asObject(entry.before)?.full_name;
    // The project itself is shown beside it.
    if (entry.entity === "project") return String(recorded);
    return names.get(entry.entity_id) ?? (recorded ? String(recorded) : "Deleted employee");
  };
  const older = new URLSearchParams(
    Object.entries({ ...filters, before: entries.at(-1)?.id })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );

  return (
    <>
      <PageHeader
        title="Audit log"
        crumbs={[{ href: "/managers", label: "Managers" }]}
        description={`Who changed what, newest first. Times and filter dates are in ${zoneName(APP_TIME_ZONE)}. A meeting's own time is in its project's timezone.`}
      />
      <AdminTabs current="audit" />
      <form className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-60">
          <SelectField help="Show only the changes one person made."
            id="actor"
            name="actor"
            label="Who"
            defaultValue={filters.actor ?? ""}
            options={[
              { value: "", label: "Anyone" },
              ...people
                .filter(({ role }) => role !== "pending" && role !== "rejected")
                .map(({ id, email }) => ({ value: id, label: email })),
              { value: "system", label: "System" },
            ]}
          />
        </div>
        <div className="w-full sm:w-60">
          <SelectField help="Show only one kind of change."
            id="action"
            name="action"
            label="Action"
            defaultValue={filters.action ?? ""}
            options={[
              { value: "", label: "Any action" },
              ...Object.entries(auditActions).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        {(["from", "to"] as const).map((name) => (
          <div key={name} className="min-w-36 flex-1 sm:flex-none">
            <Field help={name === "from" ? "The first day to show." : "The last day to show."} name={name} label={name === "from" ? "From" : "To"} type="date" defaultValue={filters[name]} />
          </div>
        ))}
        <SubmitButton variant="outline">Filter</SubmitButton>
        {filtered && (
          <ButtonLink variant="ghost" href="/managers/audit">
            Clear filters
          </ButtonLink>
        )}
      </form>

      {entries.length === 0 ? (
        <EmptyState
          icon={History}
          text={filtered || filters.before ? "No entries match these filters" : "Nothing has been recorded yet"}
        />
      ) : (
        <DataTable
          caption="Audit log"
          columns={[{ label: "Change", wide: true }, { label: "By" }, { label: "When" }]}
          rows={entries.map((entry) => {
            const context = entry.related_id && names.get(entry.related_id);
            return {
              key: String(entry.id),
              cells: [
                <div key="change">
                  <span className="font-medium">{actionLabel(entry.action)}:</span> {subject(entry)}
                  {context && <span className="text-muted-foreground"> ({context})</span>}
                  {describeChanges(entry.action, entry.before, entry.after).map((change) => (
                    <span key={change} className="block text-xs text-muted-foreground">
                      {change}
                    </span>
                  ))}
                </div>,
                entry.actor_id ? (emails.get(entry.actor_id) ?? "A deleted account") : "System",
                formatDateTime(entry.created_at, APP_TIME_ZONE),
              ],
            };
          })}
        />
      )}
      {hasOlder && (
        <Link href={`/managers/audit?${older}`} className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11">
          Older entries
        </Link>
      )}
    </>
  );
}
