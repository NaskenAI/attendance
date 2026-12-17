import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { controlClass } from "@/components/field";
import { buttonClass } from "@/components/button-styles";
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

export default async function AuditPage({ searchParams }: PageProps<"/admins/audit">) {
  await requireSuperAdmin();
  const filters = parseAuditFilters(await searchParams);
  const filtered = Boolean(filters.actor || filters.action || filters.from || filters.to);

  const supabase = await createClient();
  const [{ entries, hasOlder }, { data: people, error }] = await Promise.all([
    loadEntries(filters),
    supabase.from("profiles").select("id, email, role").order("email"),
  ]);
  if (error) throw new Error("Could not load admins", { cause: error });
  const names = await loadNames(entries);
  const emails = new Map(people.map(({ id, email }) => [id, email]));

  const subject = (entry: Entry) => {
    if (entry.entity === "profile") return emails.get(entry.entity_id) ?? "Deleted account";
    if (entry.entity === "meeting") return names.get(entry.entity_id) ?? "Deleted meeting";
    if (entry.entity === "file") return String(asObject(entry.after ?? entry.before)?.title);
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
      <h1 className="text-2xl font-bold">Admins</h1>
      <AdminTabs current="audit" />
      <h2 className="text-lg font-semibold">Audit log</h2>
      <form className="grid max-w-2xl grid-cols-2 gap-3">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="actor" className="font-medium">
            Who
          </label>
          <select id="actor" name="actor" defaultValue={filters.actor ?? ""} className={`mt-1 ${controlClass}`}>
            <option value="">Anyone</option>
            {people
              .filter(({ role }) => role !== "pending" && role !== "rejected")
              .map(({ id, email }) => (
                <option key={id} value={id}>
                  {email}
                </option>
              ))}
            <option value="system">System</option>
          </select>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="action" className="font-medium">
            Action
          </label>
          <select id="action" name="action" defaultValue={filters.action ?? ""} className={`mt-1 ${controlClass}`}>
            <option value="">Any action</option>
            {Object.entries(auditActions).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {(["from", "to"] as const).map((name) => (
          <div key={name} className="min-w-0">
            <label htmlFor={name} className="font-medium">
              {name === "from" ? "From" : "To"}
            </label>
            <input
              id={name}
              name={name}
              type="date"
              defaultValue={filters[name]}
              className={`mt-1 ${controlClass}`}
            />
          </div>
        ))}
        <div className="col-span-2 flex flex-wrap gap-3">
          <button type="submit" className={buttonClass("primary")}>
            Filter
          </button>
          {filtered && <ButtonLink href="/admins/audit">Clear filters</ButtonLink>}
        </div>
      </form>
      <p className="text-sm text-muted">
        Newest first. “From” and “To” are days in {zoneName(APP_TIME_ZONE)}. A meeting&apos;s own time is in its project&apos;s
        timezone.
      </p>

      {entries.length === 0 ? (
        <p className="text-muted">
          {filtered || filters.before ? "No entries match these filters." : "Nothing has been recorded yet."}
        </p>
      ) : (
        <ol className="divide-y divide-line rounded-lg border border-line bg-surface">
          {entries.map((entry) => {
            const context = entry.related_id && names.get(entry.related_id);
            return (
              <li key={entry.id} className="space-y-1 px-4 py-3 break-words">
                <p>
                  <span className="font-semibold">{actionLabel(entry.action)}:</span> {subject(entry)}
                  {context && <span className="text-muted"> ({context})</span>}
                </p>
                {describeChanges(entry.action, entry.before, entry.after).map((change) => (
                  <p key={change} className="text-sm">
                    {change}
                  </p>
                ))}
                <p className="text-sm text-muted">
                  {formatDateTime(entry.created_at, APP_TIME_ZONE)} by{" "}
                  {entry.actor_id ? (emails.get(entry.actor_id) ?? "a deleted account") : "System"}
                </p>
              </li>
            );
          })}
        </ol>
      )}
      {hasOlder && (
        <Link href={`/admins/audit?${older}`} className="inline-flex min-h-11 items-center text-accent underline">
          Older entries
        </Link>
      )}
    </>
  );
}
