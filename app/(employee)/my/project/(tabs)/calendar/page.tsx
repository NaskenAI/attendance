import type { Metadata } from "next";
import { CalendarView } from "@/app/calendar/calendar-view";

export const metadata: Metadata = { title: "Calendar" };

/** The full calendar, inside the employee's project. */
export default async function MyProjectCalendarPage({ searchParams }: PageProps<"/my/project/calendar">) {
  return <CalendarView query={await searchParams} base="/my/project/calendar" level={2} />;
}
