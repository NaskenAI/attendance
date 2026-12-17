import { reportBoxes, type ReportText } from "@/lib/weekly-reports";

/** A report as its reader sees it. React escapes the text, so nothing in it can run. */
export function ReportTextView({ report }: { report: ReportText }) {
  return (
    <div className="space-y-4">
      {Object.entries(reportBoxes).map(([key, { label }]) => {
        const text = report[key as keyof ReportText];
        return (
          <section key={key}>
            <h2 className="font-semibold">{label}</h2>
            <p className={`break-words whitespace-pre-line ${text ? "" : "text-muted"}`}>{text || "Nothing written"}</p>
          </section>
        );
      })}
    </div>
  );
}
