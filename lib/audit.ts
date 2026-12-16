import { z } from "zod";
import type { Json } from "@/lib/database.types";
import { formatDay } from "@/lib/dates";

export const auditActions = {
  "admin.approved": "Approved admin",
  "admin.rejected": "Rejected request",
  "admin.revoked": "Revoked admin",
  "admin.restored": "Restored admin",
  "student.created": "Added student",
  "student.edited": "Edited student",
  "student.archived": "Archived student",
  "student.restored": "Restored student",
  "student.deleted": "Deleted student",
  "attendance.marked": "Marked attendance",
  "attendance.changed": "Changed attendance",
  "attendance.cleared": "Cleared attendance",
  "session.deleted": "Deleted session",
} as const;

type AuditAction = keyof typeof auditActions;

export function actionLabel(action: string) {
  return Object.hasOwn(auditActions, action) ? auditActions[action as AuditAction] : action;
}

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/** Reads filters from the address. Anything invalid is ignored. */
const filterSchema = z.object({
  actor: optional(z.union([z.uuid(), z.literal("system")])),
  action: optional(z.enum(Object.keys(auditActions) as [AuditAction, ...AuditAction[]])),
  from: optional(z.iso.date()),
  to: optional(z.iso.date()),
  before: optional(z.coerce.number().int().positive()),
});

export type AuditFilters = z.infer<typeof filterSchema>;

export function parseAuditFilters(params: Record<string, string | string[] | undefined>) {
  return filterSchema.parse(params);
}

/** The instant a day starts in India, which the audit log uses throughout. */
export function startOfDayInIndia(date: string, addDays = 0) {
  const start = new Date(`${date}T00:00:00+05:30`);
  start.setUTCDate(start.getUTCDate() + addDays);
  return start.toISOString();
}

type JsonObject = { [key: string]: Json | undefined };

export function asObject(value: Json): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}

const studentFields = {
  full_name: "Name",
  roll_number: "Roll number",
  email: "Email",
  phone: "Phone",
  notes: "Notes",
};

const show = (value: Json | undefined) => (value === null || value === undefined ? "empty" : String(value));

/** One line for each thing an entry changed. */
export function describeChanges(action: string, beforeJson: Json, afterJson: Json) {
  const before = asObject(beforeJson);
  const after = asObject(afterJson);

  if (action === "student.edited" && before && after) {
    return Object.entries(studentFields)
      .filter(([key]) => before[key] !== after[key])
      .map(([key, label]) => `${label}: ${show(before[key])} → ${show(after[key])}`);
  }
  if (action.startsWith("attendance.")) {
    const mark = (entry: JsonObject | null) => show(entry?.status ?? "not marked");
    // Both sides are empty once the student has been permanently deleted.
    return before || after ? [`${mark(before)} → ${mark(after)}`] : [];
  }
  if (action === "session.deleted" && before) {
    const label = [formatDay(String(before.session_date)), before.start_time, before.label].filter(Boolean).join(", ");
    return [`${label}: ${before.present} present, ${before.absent} absent`];
  }
  return [];
}
