import { Clock } from "lucide-react";
import type { Metadata } from "next";
import { DataTable, RowLink } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ExportLinks } from "@/components/export-links";
import { Figures } from "@/components/figures";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { ProjectPicker } from "@/components/project-picker";
import { Tabs } from "@/components/tabs";
import { TimeChart } from "@/components/time-chart";
import { withParams } from "@/lib/addresses";
import { requireProjectViewer } from "@/lib/auth";
import { parsePeriod } from "@/lib/periods";
import { listProjects } from "@/lib/projects";
import { describeRange, formatMinutes, parseRange, teamGrid, teamRanges, toSeries, units } from "@/lib/time";
import { getMyToday, getProjectTime } from "@/lib/time-data";
import { averageLabel, parseUnit } from "@/lib/time-tables";
import { PeriodPicker } from "../period-picker";
import { AreaTabs, TIME } from "../views";

export const metadata: Metadata = { title: "Time" };

/** Time people tracked on the viewer's projects. Their labels and breaks are never here. */
export default async function TimeReportPage({ searchParams }: PageProps<"/reports/time">) {
  const { role } = await requireProjectViewer();
  const params = await searchParams;
  const [projects, { today }] = await Promise.all([listProjects(), getMyToday()]);
  if (projects.length === 0) return <NoProjects role={role} />;
  const choice = parseRange(params, teamRanges, today);
  const unit = parseUnit(params.unit);
  const project = projects.find(({ id }) => id === params.project);
  const data = await getProjectTime(choice, project?.id);
  const grid = teamGrid(data, choice, unit, today);
  const dates = choice.period === "custom" ? choice : { period: choice.period };
  const kept = { ...dates, project: project?.id };
  const total = grid.rows.reduce((sum, row) => sum + row.total, 0);
  // One project is stacked by person, and several by project.
  const series = toSeries((project ? data.people : data.projects).map(({ id, name }) => ({ key: id, name })));
  const slices = data.days.map(({ day, minutes, person, project: of }) => ({ day, minutes, key: project ? person : of }));

  return (
    <>
      <PageHeader help="reports"
        title="Reports"
        description="Time people tracked on your projects, by each project's own days. Breaks and personal labels are never shown, and time still running counts once it ends."
      />
      <ProjectPicker projects={projects} selected={project?.id ?? "all"} path="/reports/time" withAll keep={{ ...dates, unit }}>
        <PeriodPicker key={choice.period} choice={choice} options={teamRanges} path="/reports/time" keep={{ unit, ...(project && { project: project.id }) }} />
      </ProjectPicker>
      <AreaTabs path="/reports" current={TIME} choice={parsePeriod(params)} />
      <h2 className="text-base font-medium">
        {project?.name ?? "All projects"}, {describeRange(choice)}
      </h2>
      {grid.rows.length === 0 ? (
        <EmptyState icon={Clock} text="No time was tracked in this range" />
      ) : (
        <>
          <Figures
            figures={[
              { label: "Worked", value: formatMinutes(total) },
              { label: "People", value: grid.rows.length },
              { label: "Average per person", value: formatMinutes(total / grid.rows.length) },
            ]}
          />
          <TimeChart range={choice} slices={slices} series={series} />
          <section className="space-y-3">
            <Tabs
              label="Totals"
              look="switch"
              tabs={Object.entries(units).map(([key, label]) => ({
                href: withParams("/reports/time", { ...kept, unit: key }),
                label,
                current: key === unit,
              }))}
            />
            <DataTable
              wide
              caption={`Time for each person ${units[unit].toLowerCase()}`}
              columns={[
                { label: "Person", sort: "asc" },
                { label: "Total", numeric: true, sort: "desc" },
                { label: averageLabel(unit, choice, today), numeric: true, sort: "desc" },
                ...grid.columns.map((column) => ({ key: column, label: grid.label(column), numeric: true })),
              ]}
              sorted={0}
              rows={grid.rows.map((row) => ({
                key: row.id,
                values: [row.name, row.total, row.average],
                opens: true,
                cells: [
                  <RowLink key="name" href={withParams(`/reports/time/${row.id}`, kept)}>
                    {row.name}
                  </RowLink>,
                  formatMinutes(row.total),
                  row.average === null ? "None" : formatMinutes(row.average),
                  ...row.cells.map((minutes) => (minutes === 0 ? "" : formatMinutes(minutes))),
                ],
              }))}
            />
            <ExportLinks name="time for each person" report="time" params={{ ...kept, unit }} />
            <ExportLinks name="time entries" label="Download every entry" report="time-entries" params={kept} />
          </section>
        </>
      )}
    </>
  );
}
