import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";

/** To-dos are now a tab of My work. */
export default async function ToDosPage() {
  await requireMember();
  redirect("/work?tab=to-dos");
}
