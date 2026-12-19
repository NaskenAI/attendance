import { UserCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Person } from "@/components/person";
import { canManage, managesAnything } from "@/lib/access";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { matchKey } from "@/lib/employee-import";
import { listEmployees } from "@/lib/employees";
import { createClient } from "@/lib/supabase/server";
import { PeopleTabs } from "@/app/(app)/employees/people-tabs";
import { AdminTabs } from "../admin-tabs";
import { ApproveRequest, RejectRequest } from "./request-forms";

export const metadata: Metadata = { title: "Employee requests" };

export default async function EmployeeRequestsPage() {
  const profile = await requireAdmin();
  if (!(await managesAnything())) redirect("/");
  const supabase = await createClient();
  const [requests, projects, employees] = await Promise.all([
    supabase.from("employee_requests").select("*, project:projects!inner(name, timezone)").eq("status", "open").order("created_at"),
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
    listEmployees(),
  ]);
  if (requests.error || projects.error) {
    throw new Error("Could not load employee requests", { cause: requests.error ?? projects.error });
  }
  // Projects this admin can only view are no use here: nobody can be added to them.
  const managed = new Set<string>();
  for (const { id } of projects.data) if (await canManage(id)) managed.add(id);
  const alreadyListed = (request: { full_name: string; employee_id: string | null }) =>
    employees.filter(
      (employee) =>
        employee.status === "active" &&
        managed.has(employee.project.id) &&
        (matchKey(employee.full_name) === matchKey(request.full_name) ||
          (request.employee_id && matchKey(employee.employee_id ?? "") === matchKey(request.employee_id))),
    );

  return (
    <>
      <PageHeader help="people"
        title="People"
        description="People who signed in and said they are employees. Once approved, they see only their own attendance and reports."
      />
      {profile.role === "super_admin" ? <AdminTabs role={profile.role} current="requests" /> : <PeopleTabs role={profile.role} current="requests" />}
      {requests.data.length === 0 ? (
        <EmptyState icon={UserCheck} text="No requests are waiting" />
      ) : (
        <DataTable
          caption="Employee requests"
          columns={[
            { label: "Name", sort: "asc" },
            { label: "Employee ID", sort: "asc" },
            { label: "Project", sort: "asc" },
            { label: "Requested", sort: "desc" },
            { label: "Decision", hideLabel: true, wide: true },
          ]}
          rows={requests.data.map((request) => ({
            key: request.profile_id,
            values: [request.full_name, request.employee_id, request.project.name, request.created_at],
            cells: [
              <div key="name" className="space-y-2">
                <Person name={request.full_name}>
                  <span className="font-medium">{request.full_name}</span>
                  <span className="block text-xs text-muted-foreground">{request.email}</span>
                </Person>
                {alreadyListed(request).map((employee) => (
                  <p key={employee.id} className="max-w-[60ch] text-xs">
                    <span className="text-warn">Possible duplicate:</span> {employee.full_name}
                    {employee.employee_id && ` (${employee.employee_id})`} is already in {employee.project.name}. If this is
                    the same person,{" "}
                    <Link href={`/employees/${employee.id}`} className="link">
                      add the email above to their record
                    </Link>{" "}
                    instead. That links them and closes this request.
                  </p>
                ))}
              </div>,
              request.employee_id ?? <span className="text-muted-foreground">None</span>,
              request.project.name,
              formatDate(request.created_at, request.project.timezone),
              <div key="decide" className="flex flex-wrap gap-2 md:justify-end">
                <ApproveRequest
                  id={request.profile_id}
                  projects={projects.data.filter(({ id }) => managed.has(id))}
                  initial={{
                    full_name: request.full_name,
                    employee_id: request.employee_id ?? "",
                    project_id: request.project_id,
                    start_date: "",
                  }}
                />
                <RejectRequest id={request.profile_id} name={request.full_name} />
              </div>,
            ],
          }))}
        />
      )}
    </>
  );
}
