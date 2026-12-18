import { accessLevels } from "@/lib/access-levels";
import type { Table } from "@/lib/report-tables";

/** What the leaver_summary function returns. */
export type LeaverSummary = {
  person: {
    id: string;
    name: string;
    employee_id: string | null;
    email: string | null;
    phone: string | null;
    start_date: string;
    last_day: string | null;
    erased: boolean;
    status: "active" | "archived";
    github: string | null;
    note: string | null;
  };
  records: {
    project_id: string;
    project: string;
    from: string;
    to: string | null;
    moved: boolean;
    attendance: { expected: number | null; attended: number | null; percent: number | null };
  }[];
  roles: { action: string; at: string; project: string | null; level: string | null }[];
  hours: { project: string; month: string; hours: number }[];
  weekly_reports: { project: string; week_start: string; status: string; submitted_at: string | null; late: boolean | null }[];
  pull_requests: {
    repo: string;
    number: number;
    title: string;
    url: string;
    opened_at: string;
    merged_at: string | null;
    state: string;
    opened: boolean;
    merged: boolean;
    reviewed: boolean;
  }[];
  review_requests: { asked: boolean; asked_to_review: boolean; requested_at: string; cancelled_at: string | null; repo: string; number: number }[];
  emails: { direction: "from them" | "to them"; at: string; subject: string; project: string | null }[];
  files: { project: string; title: string; added_at: string }[];
  /** From leaver_work: their open items, assigned to them or created by them, and the blockers they raised. */
  work?: {
    items: { project: string; title: string; role: string; creator: string; assignee: string; due_on: string; state: string; overdue: boolean }[];
    blockers: { project: string; what: string; created_at: string; resolved_at: string | null; taker: string | null }[];
  };
};

const day = (moment: string | null) => moment?.slice(0, 10) ?? null;
const yesNo = (value: boolean) => (value ? "Yes" : "No");
const levelName = (level: string | null) => (level ? (accessLevels[level as keyof typeof accessLevels] ?? level) : null);

/** A change of role or access, in words. */
export function describeRole({ action, project, level }: LeaverSummary["roles"][number]) {
  switch (action) {
    case "access.granted":
      return `Access given: ${levelName(level)}`;
    case "access.changed":
      return `Access changed to ${levelName(level)}`;
    case "access.removed":
      return "Access removed";
    case "admin.made_employee":
      return "Changed from manager to employee";
    case "employee.made_admin":
      return "Changed from employee to manager";
    case "employee.moved":
      return "Moved to another project";
    case "employee.left":
      return "Marked as left";
    case "employee.rejoined":
      return "Restored after leaving";
    default:
      return project ?? action;
  }
}

/** Each part of the summary as a table, in the order of the page. The CSV files are named after them. */
export function summaryTables(summary: LeaverSummary): { name: string; title: string; table: Table }[] {
  const { person } = summary;
  const totalHours = Math.round(summary.hours.reduce((total, { hours }) => total + hours, 0) * 100) / 100;
  return [
    {
      name: "person",
      title: "Person",
      table: {
        columns: ["Name", "Employee ID", "Email", "Phone", "GitHub", "Start date", "Last working day"],
        rows: [[person.name, person.employee_id, person.email, person.phone, person.github, person.start_date, person.last_day]],
      },
    },
    {
      name: "projects",
      title: "Projects and attendance",
      table: {
        columns: ["Project", "From", "To", "Meetings expected", "Attended", "Attendance rate (%)"],
        rows: summary.records.map(({ project, from, to, attendance }) => [project, from, to, attendance.expected, attendance.attended, attendance.percent]),
      },
    },
    {
      name: "roles",
      title: "Roles and access",
      table: {
        columns: ["Date", "Change", "Project"],
        rows: summary.roles.map((role) => [day(role.at), describeRole(role), role.project]),
      },
    },
    {
      name: "hours",
      title: "Hours by project and month",
      table: {
        columns: ["Month", "Project", "Hours"],
        rows: summary.hours.map(({ month, project, hours }) => [month, project, hours]),
        footer: summary.hours.length > 1 ? [["Total", null, totalHours]] : undefined,
      },
    },
    {
      name: "weekly-reports",
      title: "Weekly reports",
      table: {
        columns: ["Week starting", "Project", "Status", "Submitted", "Late"],
        rows: summary.weekly_reports.map(({ week_start, project, status, submitted_at, late }) => [
          week_start, project, status, day(submitted_at), late === null ? null : yesNo(late),
        ]),
      },
    },
    {
      name: "pull-requests",
      title: "Pull requests",
      table: {
        columns: ["Opened", "Repository", "Number", "Title", "Opened by them", "Merged by them", "Reviewed by them", "Merged", "Link"],
        rows: summary.pull_requests.map((pull) => [
          day(pull.opened_at), pull.repo, pull.number, pull.title, yesNo(pull.opened), yesNo(pull.merged), yesNo(pull.reviewed), day(pull.merged_at), pull.url,
        ]),
      },
    },
    {
      name: "review-requests",
      title: "Review requests",
      table: {
        columns: ["Date", "Pull request", "They asked", "They were asked", "Cancelled"],
        rows: summary.review_requests.map((request) => [
          day(request.requested_at), `${request.repo}#${request.number}`, yesNo(request.asked), yesNo(request.asked_to_review), day(request.cancelled_at),
        ]),
      },
    },
    {
      name: "emails",
      title: "Emails",
      table: {
        columns: ["Date", "Direction", "Subject", "Project"],
        rows: summary.emails.map(({ at, direction, subject, project }) => [day(at), direction === "from them" ? "From them" : "To them", subject, project]),
      },
    },
    {
      name: "open-work-items",
      title: "Open work items",
      table: {
        columns: ["Project", "Work item", "Theirs because", "Asked by", "Assigned to", "Due", "Overdue"],
        rows: (summary.work?.items ?? []).map((item) => [item.project, item.title, item.role, item.creator, item.assignee, item.due_on, yesNo(item.overdue)]),
      },
    },
    {
      name: "blockers-raised",
      title: "Blockers they raised",
      table: {
        columns: ["Raised", "Project", "Blocked", "Resolved", "Who's on it"],
        rows: (summary.work?.blockers ?? []).map((blocker) => [day(blocker.created_at), blocker.project, blocker.what, day(blocker.resolved_at), blocker.taker]),
      },
    },
    {
      name: "files",
      title: "Files added",
      table: { columns: ["Date", "Project", "Title"], rows: summary.files.map(({ added_at, project, title }) => [day(added_at), project, title]) },
    },
  ];
}
