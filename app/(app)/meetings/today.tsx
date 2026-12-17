import { Status, type StatusTone } from "@/components/status";
import { formatDay, formatTime, zoneName } from "@/lib/dates";
import type { ProjectOverview, TodayStatus } from "@/lib/project-home";

const statuses: Record<TodayStatus, { label: string; tone: StatusTone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  in_progress: { label: "In progress", tone: "neutral" },
  done: { label: "Done", tone: "good" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function TodayStatusLine({ today }: { today: NonNullable<ProjectOverview["today"]> }) {
  const { label, tone } = statuses[today.status];
  const counts = today.status === "done" || today.status === "in_progress";
  return (
    <Status tone={tone}>
      {label}
      {counts && `, ${today.attended} of ${today.expected} attended`}
    </Status>
  );
}

/** A project's day in one or two sentences. */
export function describeToday({ today, next, timezone }: ProjectOverview) {
  const zone = zoneName(timezone);
  const following = next
    ? `The next meeting is on ${formatDay(next.day)} at ${formatTime(next.start_time)} ${zone}.`
    : "No other meeting is scheduled.";
  if (!today) return next ? `No meeting today. ${following}` : "No meeting today, and none is scheduled.";
  const meeting = `Today's ${formatTime(today.start_time)} meeting`;
  const counts = `${today.attended} of ${today.expected} attended`;
  switch (today.status) {
    case "not_started":
      return `${meeting} (${zone}) has not started. ${today.expected} ${today.expected === 1 ? "person is" : "people are"} expected.`;
    case "in_progress":
      return `${meeting} (${zone}) is in progress, with ${counts.replace(" attended", " marked as attended")}.`;
    case "done":
      return `${meeting} is done: ${counts}. ${following}`;
    case "cancelled":
      return `${meeting} was cancelled. ${following}`;
  }
}
