import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";

/** Time settings are in Settings now: the time zone under Profile, targets and labels under Time tracking. */
export default async function TimeSettingsPage() {
  await requireMember();
  redirect("/settings#time-tracking");
}
