import { Users } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { NoProjects } from "@/components/no-projects";
import { PageHeader } from "@/components/page-header";
import { Tabs } from "@/components/tabs";
import { movedToProject } from "@/lib/addresses";
import { requireProjectViewer } from "@/lib/auth";
import { isFormer, listEmployees } from "@/lib/employees";
import { listProjects } from "@/lib/projects";
import { EmployeeList } from "./employee-list";

import { RetentionForm } from "../leavers/retention-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

/** Everyone, in every project. One project's people are in its People tab. */
export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const { role } = await requireProjectViewer();
  const params = await searchParams;
  const moved = movedToProject(params, "people");
  if (moved) redirect(moved);
  const archived = params.show === "archived";
  const [all, projects] = await Promise.all([listEmployees(), listProjects()]);
  const employees = all.filter((employee) => isFormer(employee) === archived);

  if (projects.length === 0) {
    return (
      <>
        <PageHeader title="People" />
        <HowThisPageWorks part="people" />
        <NoProjects role={role} />
      </>
    );
  }
  return (
    <>
      <PageHeader title="People" description={`Everyone in ${role === "super_admin" ? "every project" : "your projects"}. To add someone, open their project and choose People.`} />
      <Tabs
        label="People lists"
        look="switch"
        tabs={[
          { href: "/employees", label: "Active", current: !archived },
          { href: "/employees?show=archived", label: "Archived", current: archived },
        ]}
      />
      {employees.length > 0 ? (
        <EmployeeList key={String(archived)} caption="People in every project" employees={employees} showProject showLeft={archived} />
      ) : (
        <EmptyState icon={Users} text={archived ? "No archived employees" : "No active employees"} />
      )}
      {archived && role === "super_admin" && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Keep records of former employees</h2>
          <p className="text-muted-foreground">
            Former employees keep their history so that reports and letters stay right. You can have their personal details removed some years
            after they leave.
          </p>
          <RetentionForm years={await getRetentionYears()} />
        </section>
      )}
    </>
  );
}

async function getRetentionYears() {
  const { data, error } = await (await createClient()).from("retention_settings").select("years").maybeSingle();
  if (error) throw new Error("Could not load the setting", { cause: error });
  return data?.years ?? null;
}
