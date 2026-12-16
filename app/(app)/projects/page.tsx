import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/button-link";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  await requireAdmin();
  const archived = (await searchParams).show === "archived";

  const supabase = await createClient();
  const { data: projects, error } = await supabase
    .from("projects")
    .select("id, name, description, employees(count)")
    .eq("archived", archived)
    .eq("employees.status", "active")
    .order("name");
  if (error) throw new Error("Could not load projects", { cause: error });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Projects</h1>
        <ButtonLink href="/projects/new" variant="primary">
          New project
        </ButtonLink>
      </div>
      <Tabs
        label="Project lists"
        tabs={[
          { href: "/projects", label: "Active", current: !archived },
          { href: "/projects?show=archived", label: "Archived", current: archived },
        ]}
      />
      {projects.length === 0 ? (
        <p className="text-muted">
          {archived ? (
            "No archived projects."
          ) : (
            <>
              No projects yet.{" "}
              <Link href="/projects/new" className="text-accent underline">
                Create a project
              </Link>
            </>
          )}
        </p>
      ) : (
        <ul className="space-y-3">
          {projects.map((item) => {
            const count = item.employees[0]?.count ?? 0;
            return (
              <li key={item.id} className="space-y-2 rounded-lg border border-line bg-surface p-4">
                <h2 className="font-semibold break-words">{item.name}</h2>
                {item.description && <p className="text-sm break-words text-muted">{item.description}</p>}
                <div className="flex flex-wrap gap-x-5">
                  <Link
                    href={`/employees?project=${item.id}`}
                    className="flex min-h-11 items-center text-accent underline"
                    aria-label={`${count} ${count === 1 ? "employee" : "employees"} in ${item.name}`}
                  >
                    {count} {count === 1 ? "employee" : "employees"}
                  </Link>
                  <Link
                    href={`/projects/${item.id}`}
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
