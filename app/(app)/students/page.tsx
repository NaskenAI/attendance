import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/auth";
import { getClass } from "@/lib/classes";
import { listStudents } from "@/lib/students";
import { createClient } from "@/lib/supabase/server";
import { ClassPicker } from "./class-picker";
import { StudentList } from "./student-list";

export const metadata: Metadata = { title: "Students" };

export default async function StudentsPage({ searchParams }: PageProps<"/students">) {
  await requireAdmin();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: active, error } = await supabase
    .from("classes")
    .select("id, name")
    .eq("archived", false)
    .order("name");
  if (error) throw new Error("Could not load classes", { cause: error });

  const classId = params.class ?? (active.length === 1 ? active[0].id : undefined);
  const selected = classId === undefined ? undefined : await getClass(classId);
  // An archived class is reached from the Classes page, so the picker must still name it.
  const classes = selected?.archived ? [{ id: selected.id, name: `${selected.name} (archived)` }, ...active] : active;

  return (
    <>
      <h1 className="text-2xl font-bold">Students</h1>
      {classes.length === 0 ? (
        <p className="text-muted">
          No classes yet.{" "}
          <Link href="/classes/new" className="text-accent underline">
            Create a class
          </Link>{" "}
          before adding students.
        </p>
      ) : (
        <ClassPicker classes={classes} selected={selected?.id} />
      )}
      {selected && (
        <ClassStudents
          classId={selected.id}
          classArchived={selected.archived}
          archived={params.show === "archived"}
          added={Number(params.added)}
        />
      )}
    </>
  );
}

type ClassStudentsProps = { classId: string; classArchived: boolean; archived: boolean; added: number };

async function ClassStudents({ classId, classArchived, archived, added }: ClassStudentsProps) {
  const all = await listStudents(classId);
  const students = all.filter((student) => (student.status === "archived") === archived);
  const link = `/students?class=${classId}`;

  return (
    <>
      {added > 0 && (
        <p role="status" className="font-medium">
          ✓ {added} {added === 1 ? "student" : "students"} added.
        </p>
      )}
      {classArchived ? (
        <p className="text-muted">
          This class is archived.{" "}
          <Link href={`/classes/${classId}`} className="text-accent underline">
            Restore it
          </Link>{" "}
          to add students.
        </p>
      ) : (
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/students/new?class=${classId}`} variant="primary">
            Add student
          </ButtonLink>
          <ButtonLink href={`/students/import?class=${classId}`}>Add many</ButtonLink>
        </div>
      )}
      <Tabs
        label="Student lists"
        tabs={[
          { href: link, label: "Active", current: !archived },
          { href: `${link}&show=archived`, label: "Archived", current: archived },
        ]}
      />
      {students.length > 0 ? (
        <StudentList key={String(archived)} students={students} />
      ) : (
        <p className="text-muted">
          {archived ? (
            "No archived students."
          ) : classArchived || all.length > 0 ? (
            "No active students."
          ) : (
            <>
              No students yet.{" "}
              <Link href={`/students/import?class=${classId}`} className="text-accent underline">
                Add students
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}
