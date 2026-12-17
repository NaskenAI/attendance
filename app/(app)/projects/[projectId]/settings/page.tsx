import type { Metadata } from "next";
import { SubmitButton } from "@/components/button";
import { requireAdmin } from "@/lib/auth";
import { getProject, getSchedule } from "@/lib/projects";
import { isReportEmailReady } from "@/lib/report-emails";
import { timeZoneNames } from "@/lib/timezones";
import { setProjectArchived } from "../../actions";
import { ProjectForm } from "../../project-form";
import { Repositories } from "./repositories";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettingsPage({ params }: PageProps<"/projects/[projectId]/settings">) {
  await requireAdmin();
  const item = await getProject((await params).projectId);
  const schedule = await getSchedule(item.id);

  return (
    <>
      <ProjectForm
        projectId={item.id}
        timeZones={timeZoneNames()}
        emailReady={isReportEmailReady()}
        initial={{
          name: item.name,
          description: item.description ?? "",
          timezone: item.timezone,
          start_date: item.start_date ?? "",
          low_attendance_threshold: String(item.low_attendance_threshold),
          weekdays: schedule.weekdays.join(","),
          weekly_reports: item.weekly_reports ? "on" : "",
          report_due_weekday: String(item.report_due_weekday),
          share_reports: item.share_reports ? "on" : "",
          remind_day_before: item.remind_day_before ? "on" : "",
          start_time: schedule.start_time?.slice(0, 5) ?? "",
        }}
      />
      <Repositories projectId={item.id} />
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{item.archived ? "This project is archived" : "Archive this project"}</h2>
        <p className="text-muted">
          {item.archived
            ? "Restore it to add employees and bring back its regular meetings."
            : "Hides the project from the active list. It has no regular meetings from today. Its employees and attendance are kept, and you can restore it."}
        </p>
        <form action={setProjectArchived.bind(null, item.id, !item.archived)}>
          <SubmitButton variant="secondary">{item.archived ? "Restore project" : "Archive project"}</SubmitButton>
        </form>
      </section>
    </>
  );
}
