import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";

/** To-dos shared with the viewer are now under My work, My to-dos. */
export default async function SharedToDosPage() {
  await requireMember();
  redirect("/work?tab=to-dos&view=shared");
}
