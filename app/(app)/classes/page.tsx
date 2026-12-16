import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Classes" };

export default async function ClassesPage({ searchParams }: PageProps<"/classes">) {
  await requireAdmin();
  const archived = (await searchParams).show === "archived";

  const supabase = await createClient();
  const { data: classes, error } = await supabase
    .from("classes")
    .select("id, name, description, students(count)")
    .eq("archived", archived)
    .eq("students.status", "active")
    .order("name");
  if (error) throw new Error("Could not load classes", { cause: error });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Classes</h1>
        <ButtonLink href="/classes/new" variant="primary">
          New class
        </ButtonLink>
      </div>
      <Tabs
        label="Class lists"
        tabs={[
          { href: "/classes", label: "Active", current: !archived },
          { href: "/classes?show=archived", label: "Archived", current: archived },
        ]}
      />
      {classes.length === 0 ? (
        <p className="text-muted">
          {archived ? (
            "No archived classes."
          ) : (
            <>
              No classes yet.{" "}
              <Link href="/classes/new" className="text-accent underline">
                Create a class
              </Link>
            </>
          )}
        </p>
      ) : (
        <ul className="space-y-3">
          {classes.map((item) => {
            const count = item.students[0]?.count ?? 0;
            return (
              <li key={item.id} className="space-y-2 rounded-lg border border-line bg-surface p-4">
                <h2 className="font-semibold break-words">{item.name}</h2>
                {item.description && <p className="text-sm break-words text-muted">{item.description}</p>}
                <div className="flex flex-wrap gap-x-5">
                  <Link
                    href={`/students?class=${item.id}`}
                    className="flex min-h-11 items-center text-accent underline"
                    aria-label={`${count} ${count === 1 ? "student" : "students"} in ${item.name}`}
                  >
                    {count} {count === 1 ? "student" : "students"}
                  </Link>
                  <Link
                    href={`/classes/${item.id}`}
                    className="flex min-h-11 items-center text-accent underline"
                    aria-label={`Edit ${item.name}`}
                  >
                    Edit
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
