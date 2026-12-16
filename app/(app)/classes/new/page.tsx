import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { timeZoneNames } from "@/lib/timezones";
import { ClassForm } from "../class-form";

export const metadata: Metadata = { title: "New class" };

export default async function NewClassPage() {
  await requireAdmin();
  return (
    <>
      <h1 className="text-2xl font-bold">New class</h1>
      <ClassForm classId={null} timeZones={timeZoneNames()} />
    </>
  );
}
