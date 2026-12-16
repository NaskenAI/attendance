import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/button";
import { requireAdmin } from "@/lib/auth";
import { getClass } from "@/lib/classes";
import { timeZoneNames } from "@/lib/timezones";
import { setClassArchived } from "../actions";
import { ClassForm } from "../class-form";

export const metadata: Metadata = { title: "Edit class" };

export default async function EditClassPage({ params }: PageProps<"/classes/[classId]">) {
  await requireAdmin();
  const item = await getClass((await params).classId);

  return (
    <>
      <Link href={`/students?class=${item.id}`} className="inline-flex min-h-11 items-center text-accent underline">
        Students in this class
      </Link>
      <h1 className="text-2xl font-bold break-words">Edit {item.name}</h1>
      <ClassForm
        classId={item.id}
        timeZones={timeZoneNames()}
        initial={{
          name: item.name,
          description: item.description ?? "",
          timezone: item.timezone,
          term_start_date: item.term_start_date ?? "",
          low_attendance_threshold: String(item.low_attendance_threshold),
        }}
      />
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{item.archived ? "This class is archived" : "Archive this class"}</h2>
        <p className="text-muted">
          {item.archived
            ? "Restore it to add students again."
            : "Hides the class from the active list. Its students and attendance are kept, and you can restore it."}
        </p>
        <form action={setClassArchived.bind(null, item.id, !item.archived)}>
          <SubmitButton variant="secondary">{item.archived ? "Restore class" : "Archive class"}</SubmitButton>
        </form>
      </section>
    </>
  );
}
