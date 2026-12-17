import type { ReportKind } from "@/lib/report-tables";
import type { ReviewTable } from "@/lib/reviews";

type Props = {
  /** What is being downloaded, for screen readers. */
  name: string;
  /** The words before the links. */
  label?: string;
  report: ReportKind | ReviewTable | "weekly-reports" | "time" | "time-entries";
  /** Project or employee, and the period. */
  params: Record<string, string | undefined>;
};

/** Downloads of the report shown above or below them. */
export function ExportLinks({ name, label = "Download", report, params }: Props) {
  const query = (format: string) =>
    new URLSearchParams(
      Object.entries({ report, ...params, format }).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
  return (
    <p className="flex flex-wrap items-center gap-x-4">
      <span className="text-muted-foreground">{label}</span>
      {(["csv", "xlsx"] as const).map((format) => (
        // A plain link: the router must not try to open a file as a page.
        <a
          key={format}
          href={`/reports/export?${query(format)}`}
          download
          aria-label={`Download ${name} as ${format === "csv" ? "CSV" : "Excel"}`}
          className="link flex min-h-9 items-center pointer-coarse:min-h-11"
        >
          {format === "csv" ? "CSV" : "Excel"}
        </a>
      ))}
    </p>
  );
}
