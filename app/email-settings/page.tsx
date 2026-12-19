import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";

/** Email settings are in Settings, Notifications. */
export default async function EmailSettingsPage() {
  await requireMember();
  redirect("/settings#notifications");
}
