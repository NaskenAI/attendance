import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { withParams } from "@/lib/addresses";
import { requireMember } from "@/lib/auth";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Calendar" };

/** Managers' and the Owner's calendar. An employee's is a tab of their project; old links still get there. */
export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const [profile, query] = await Promise.all([requireMember(), searchParams]);
  if (profile.role === "employee") redirect(withParams("/my/project/calendar", query));
  return <CalendarView query={query} base="/calendar" />;
}
