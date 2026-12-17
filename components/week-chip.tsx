import { StatusChip } from "@/components/status-chip";
import { weekStatuses, type WeekStatus } from "@/lib/weekly-reports";

export function WeekChip({ status }: { status: WeekStatus }) {
  const { label, tone, icon } = weekStatuses[status];
  return (
    <StatusChip tone={tone} icon={icon}>
      {label}
    </StatusChip>
  );
}
