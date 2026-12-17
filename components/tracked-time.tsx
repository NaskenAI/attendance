import { formatMinutes } from "@/lib/time";
import { getReportMinutes } from "@/lib/time-data";

/** The time someone tracked on the project in a report's week. It is read here and never typed. */
export async function TrackedTime({ employeeId, week }: { employeeId: string; week: string }) {
  const minutes = await getReportMinutes(employeeId, week);
  if (minutes === null) return null;
  return (
    <p>
      <span className="text-muted-foreground">Time tracked on this project in the week:</span>{" "}
      <span className="font-medium">{minutes === 0 ? "none" : formatMinutes(minutes)}</span>
    </p>
  );
}
