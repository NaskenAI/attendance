import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireProjectViewer } from "@/lib/auth";
import { download } from "@/lib/download";
import { parsePeriod } from "@/lib/periods";
import { getProject } from "@/lib/projects";
import { getEmployeeReport, getReport } from "@/lib/report-data";
import { getReportGrid } from "@/lib/weekly-report-data";
import { weeklyReportsTable } from "@/lib/weekly-reports";
import { describePeriod, reportTables, type ReportKind, type Table } from "@/lib/report-tables";
import { getLinkedAccounts, getProjectReviews } from "@/lib/review-data";
import { describeRange, parseRange, teamRanges } from "@/lib/time";
import { getMyToday, getProjectEntries, getProjectTime } from "@/lib/time-data";
import { parseUnit, teamEntriesTable, teamTable } from "@/lib/time-tables";
import { githubIdsIn, parseReviewPeriod, reviewReport, reviewTables, type ReviewTable } from "@/lib/reviews";

const isReviews = (kind: string): kind is ReviewTable => Object.hasOwn(reviewTables, kind);
const isReport = (kind: string): kind is ReportKind => Object.hasOwn(reportTables, kind);

async function loadTable(params: Record<string, string>): Promise<{ table: Table; name: string }> {
  const kind = params.report ?? "";
  const choice = parsePeriod(params);
  if (kind === "time" || kind === "time-entries") {
    const project = params.project === undefined || params.project === "all" ? undefined : await getProject(params.project);
    const { today } = await getMyToday();
    const range = parseRange(params, teamRanges, today);
    // The database answers only for projects the viewer can see.
    const table =
      kind === "time"
        ? teamTable(await getProjectTime(range, project?.id), range, parseUnit(params.unit), today)
        : teamEntriesTable(await getProjectEntries(range, project?.id, z.uuid().safeParse(params.person).data));
    return { table, name: `${project?.name ?? "All projects"} ${kind === "time" ? "time" : "time entries"} ${describeRange(range)}` };
  }
  if (kind === "weekly-reports") {
    const project = params.project === undefined || params.project === "all" ? undefined : await getProject(params.project);
    const grid = await getReportGrid({ ...choice, projectId: project?.id });
    const period = describePeriod(choice.period, { ...grid, project: project ? { ...project, threshold: 0 } : null });
    return {
      table: weeklyReportsTable(grid, !project),
      name: `${project?.name ?? "All projects"} weekly reports ${period.replace("All meetings", "All weeks")}`,
    };
  }
  if (isReviews(kind)) {
    const project = await getProject(params.project);
    const choice = parseReviewPeriod(params);
    // The database answers only someone who can view the project.
    const data = await getProjectReviews(project.id, choice);
    return {
      table: reviewTables[kind](reviewReport(data, await getLinkedAccounts(project.id, githubIdsIn(data)))),
      name: `${project.name} ${kind === "reviews" ? "reviews" : "who reviewed whom"} ${describePeriod(choice.period, { ...data, project })}`,
    };
  }
  if (!isReport(kind)) notFound();
  if (kind === "history") {
    const { report, employee } = await getEmployeeReport(params.employee, choice);
    return {
      table: reportTables.history(report),
      name: `${employee.full_name} meetings ${describePeriod(choice.period, report)}`,
    };
  }
  const project = params.project === undefined || params.project === "all" ? undefined : await getProject(params.project);
  const report = await getReport({ ...choice, projectId: project?.id, includeNotes: kind === "meetings" });
  return {
    table: reportTables[kind](report),
    name: `${project?.name ?? "All projects"} ${kind} ${describePeriod(choice.period, report)}`,
  };
}

export async function GET(request: NextRequest) {
  await requireProjectViewer();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const format = z.enum(["csv", "xlsx"]).safeParse(params.format);
  if (!format.success) notFound();

  const { table, name } = await loadTable(params);
  return download(table, name, format.data);
}
