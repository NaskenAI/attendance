import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { keepQuery } from "@/lib/moved";

/** The Timeline is now Calendar's "Team day" view. A week asked for opens at its first day. */
export default async function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  await requireMember();
  redirect(`/calendar${keepQuery(await searchParams, ["date", "project", "person", "kind"], { view: "team" })}`);
}
