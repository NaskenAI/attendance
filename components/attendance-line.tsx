import Link from "next/link";
import { getMyAttendance } from "@/lib/my-account";

/** One quiet line about the viewer's own attendance this month, with the way to the rest. No colour, even when it's low. */
export async function AttendanceLine() {
  const attendance = await getMyAttendance({ period: "this-month", from: undefined, to: undefined });
  const { attended, expected } = attendance.employees[0] ?? { attended: 0, expected: 0 };
  return (
    <p className="text-xs text-muted-foreground">
      Attendance: {expected === 0 ? "no meetings yet this month" : `${attended} of ${expected} ${expected === 1 ? "meeting" : "meetings"} this month`} ·{" "}
      <Link href="/my/attendance" className="underline-offset-4 hover:underline">
        History
      </Link>
    </p>
  );
}
