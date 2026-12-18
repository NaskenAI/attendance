import type { Metadata } from "next";
import { SubmitButton } from "@/components/button";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { PageTip } from "@/components/page-tip";
import { requireManager } from "@/lib/access";
import { getProject, getSchedule } from "@/lib/projects";
import { isReportEmailReady } from "@/lib/report-emails";
import { timeZoneNames } from "@/lib/timezones";
import { setProjectArchived } from "../../actions";
import { ProjectForm } from "../../project-form";
import { ProjectAccess } from "./access";
import { Repositories } from "./repositories";
import { WorkSettings } from "./work-settings";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettingsPage({ params }: PageProps<"/projects/[projectId]/settings">) {
  const item = await getProject((await params).projectId);
  const { role } = await requireManager(item.id);
  const schedule = await getSchedule(item.id);

  return (
    <>
      <HowThisPageWorks part="projectSettings" />
      <PageTip id="project-settings" />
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
      <WorkSettings projectId={item.id} days={item.work_due_days} />
      {role === "super_admin" && (
        <>
          <ProjectAccess projectId={item.id} name={item.name} />
          <section className="max-w-xl space-y-3 border-t pt-6">
            <h2 className="text-base font-medium">{item.archived ? "This project is archived" : "Archive this project"}</h2>
            <p className="text-muted-foreground">
              {item.archived
                ? "Restore it to add employees and bring back its regular meetings."
                : "Hides the project from the active list. It has no regular meetings from today. Its employees and attendance are kept, and you can restore it."}
            </p>
            <form action={setProjectArchived.bind(null, item.id, !item.archived)}>
              <SubmitButton variant="outline">{item.archived ? "Restore project" : "Archive project"}</SubmitButton>
            </form>
          </section>
        </>
      )}
    </>
  );
}
