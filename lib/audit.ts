import { z } from "zod";
import { accessLevels, type AccessChoice } from "@/lib/access-levels";
import type { Json } from "@/lib/database.types";
import { formatDay, formatWeek, meetingName, zoneName } from "@/lib/dates";
import { formatSpan } from "@/lib/time";

export const auditActions = {
  "admin.approved": "Approved manager",
  "admin.rejected": "Rejected request",
  "admin.revoked": "Revoked manager",
  "admin.restored": "Restored manager",
  "admin.made_employee": "Made manager an employee",
  "employee.made_admin": "Made employee a manager",
  "access.granted": "Gave project access",
  "access.changed": "Changed project access",
  "access.removed": "Removed project access",
  "employee.created": "Added employee",
  "employee.edited": "Edited employee",
  "employee.archived": "Archived employee",
  "employee.restored": "Restored employee",
  "employee.deleted": "Deleted employee",
  "employee.moved": "Moved employee",
  "employee.left": "Marked employee as left",
  "employee.rejoined": "Restored employee who left",
  "employee.erased": "Erased personal details",
  "manager.left": "Marked manager as left",
  "work.escalation.emailed": "Emailed overdue work items",
  "feedback.emailed": "Emailed an update on feedback",
  "knowledge.emailed": "Emailed about required reading",
  "attention.emailed": "Emailed a morning summary",
  "manager.rejoined": "Restored manager who left",
  "retention.changed": "Changed how long records are kept",
  "employee.linked": "Linked sign-in account",
  "employee.unlinked": "Unlinked sign-in account",
  "employee_request.approved": "Approved employee request",
  "employee_request.rejected": "Rejected employee request",
  "file.added": "Added file link",
  "file.edited": "Edited file link",
  "file.deleted": "Deleted file link",
  "github.connected": "Connected GitHub account",
  "github.disconnected": "Disconnected GitHub account",
  "github.reminded": "Reminded to connect GitHub",
  "repository.added": "Added GitHub repository",
  "repository.removed": "Removed GitHub repository",
  "report.submitted": "Submitted weekly report",
  "report.reopened": "Reopened weekly report",
  "time.added": "Added time by hand",
  "time.edited": "Edited time",
  "time.deleted": "Deleted time",
  "time.unlocked": "Unlocked time",
  "attendance.marked": "Marked as attended",
  "attendance.cleared": "Marked as missed",
  "meeting.cancelled": "Cancelled meeting",
  "meeting.edited": "Edited meeting",
  "meeting.notes_edited": "Edited discussion notes",
  "meeting.deleted": "Deleted meeting",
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

/** The instant a day starts in India: the audit log covers every project, so it has one timezone of its own. */
export function startOfDayInIndia(date: string, addDays = 0) {
  const start = new Date(`${date}T00:00:00+05:30`);
  start.setUTCDate(start.getUTCDate() + addDays);
  return start.toISOString();
}

type JsonObject = { [key: string]: Json | undefined };

export function asObject(value: Json): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}

const employeeFields = {
  full_name: "Name",
  employee_id: "Employee ID",
  email: "Email",
  start_date: "Start date",
  phone: "Phone",
  notes: "Notes",
};

const show = (value: Json | undefined) => (value === null || value === undefined ? "empty" : String(value));

const meetingTime = (meeting: JsonObject) =>
  meetingName(String(meeting.meeting_date), String(meeting.start_time ?? "00:00"));

/** One line for each thing an entry changed. */
export function describeChanges(action: string, beforeJson: Json, afterJson: Json) {
  const before = asObject(beforeJson);
  const after = asObject(afterJson);

  if (action === "employee.edited" && before && after) {
    return Object.entries(employeeFields)
      .filter(([key]) => before[key] !== after[key])
      .map(([key, label]) => `${label}: ${show(before[key])} changed to ${show(after[key])}`);
  }
  if ((action === "employee.left" || action === "manager.left") && after) {
    return [`Last working day: ${formatDay(String(after.last_day))}`];
  }
  if (action === "employee.erased" && after) {
    return [`Now shown as ${show(after.name)}`];
  }
  if (action === "retention.changed") {
    const years = (value: JsonObject | null) => (value?.years ? `${value.years} years` : "for ever");
    return [`Kept ${years(before)} changed to ${years(after)}`];
  }
  if (action === "employee.moved" && before && after) {
    return [`Project: ${show(before.project)} changed to ${show(after.project)}`, `From: ${formatDay(String(after.date))}`];
  }
  if (action.startsWith("access.")) {
    const name = (details: JsonObject | null) => accessLevels[(details?.level ?? "none") as AccessChoice];
    return [`Access: ${name(before)} changed to ${name(after)}`];
  }
  if (action.startsWith("file.")) {
    if (!before || !after) return [`Link: ${show((after ?? before)?.url)}`];
    const changes = [["Title", "title"], ["Type", "kind"], ["Link", "url"]]
      .filter(([, key]) => before[key] !== after[key])
      .map(([label, key]) => `${label}: ${show(before[key])} changed to ${show(after[key])}`);
    return changes.length ? changes : ["Changed what it is for"];
  }
  if (action.startsWith("time.")) {
    // Time on a label, and breaks, are private to their owner.
    const show = (entry: JsonObject | null) =>
      entry?.personal
        ? "A label or a break, which is private"
        : entry && `${entry.project}, ${formatDay(String(entry.start).slice(0, 10))}, ${formatSpan(String(entry.start), String(entry.end))} ${zoneName(String(entry.timezone))}`;
    return [before && after ? `${show(before)} changed to ${show(after)}` : (show(after ?? before) ?? "")];
  }
  if (action.startsWith("github.")) {
    const details = after ?? before;
    return details ? [`GitHub username: ${show(details.login)}`] : [];
  }
  if (action.startsWith("report.") && after) {
    return [`Week of ${formatWeek(String(after.week_start))}${after.late ? ", late" : ""}`];
  }
  if (action === "meeting.edited" && before && after) {
    return [
      ...(before.name === after.name ? [] : [`Name: ${show(before.name)} changed to ${show(after.name)}`]),
      ...(meetingTime(before) === meetingTime(after) ? [] : [`Time: ${meetingTime(before)} changed to ${meetingTime(after)}`]),
      ...(before.status === after.status ? [] : ["Changed from cancelled to held"]),
    ];
  }
  if (action === "meeting.deleted" && before) {
    const details = `${show(before.name)} (${meetingTime(before)})`;
    return [before.status === "cancelled" ? `${details}, cancelled` : `${details}: ${before.attended} attended`];
  }
  return [];
}
