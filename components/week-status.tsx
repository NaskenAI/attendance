import { Status } from "@/components/status";
import { weekStatuses, type WeekStatus as WeekStatusName } from "@/lib/weekly-reports";

export function WeekStatus({ status }: { status: WeekStatusName }) {
  const { label, tone } = weekStatuses[status];
  return <Status tone={tone}>{label}</Status>;
}
