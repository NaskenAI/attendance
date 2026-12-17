import { reportBoxes, type ReportText } from "@/lib/weekly-reports";

/** A report as its reader sees it. React escapes the text, so nothing in it can run. */
export function ReportTextView({ report }: { report: ReportText }) {
  return (
    <div className="max-w-[75ch] space-y-4">
      {Object.entries(reportBoxes).map(([key, { label }]) => {
        const text = report[key as keyof ReportText];
        return (
          <section key={key}>
            <h2 className="text-base font-medium">{label}</h2>
            <p className={`break-words whitespace-pre-line ${text ? "" : "text-muted-foreground"}`}>{text || "Nothing written"}</p>
          </section>
        );
      })}
    </div>
  );
}
