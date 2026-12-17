import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { matchKey } from "@/lib/employee-import";
import { listEmployees } from "@/lib/employees";
import { createClient } from "@/lib/supabase/server";
import { AdminTabs } from "../admin-tabs";
import { ApproveForm, RejectForm } from "./request-forms";

export const metadata: Metadata = { title: "Employee requests" };

export default async function EmployeeRequestsPage() {
  const profile = await requireAdmin();
  const supabase = await createClient();
  const [requests, projects, employees] = await Promise.all([
    supabase.from("employee_requests").select("*, project:projects!inner(timezone)").eq("status", "open").order("created_at"),
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
    listEmployees(),
  ]);
  if (requests.error || projects.error) {
    throw new Error("Could not load employee requests", { cause: requests.error ?? projects.error });
  }
  const alreadyListed = (request: { full_name: string; employee_id: string | null }) =>
    employees.filter(
      (employee) =>
        employee.status === "active" &&
        (matchKey(employee.full_name) === matchKey(request.full_name) ||
          (request.employee_id && matchKey(employee.employee_id ?? "") === matchKey(request.employee_id))),
    );

  return (
    <>
      <h1 className="text-2xl font-bold">{profile.role === "super_admin" ? "Admins" : "Employee requests"}</h1>
      {profile.role === "super_admin" && <AdminTabs current="requests" />}
      <p className="max-w-xl text-muted">
        People who signed in and said they are employees. Once approved, they see only their own attendance and reports.
      </p>
      {requests.data.length === 0 ? (
        <p className="text-muted">No requests are waiting.</p>
      ) : (
        <ul className="max-w-xl space-y-3">
          {requests.data.map((request) => (
            <li key={request.profile_id} className="space-y-4 rounded-lg border border-line bg-surface p-4">
              <div>
                <h2 className="font-semibold break-words">{request.full_name}</h2>
                <p className="break-words text-muted">{request.email}</p>
                <p className="text-sm text-muted">Asked on {formatDate(request.created_at, request.project.timezone)}</p>
              </div>
              {alreadyListed(request).map((employee) => (
                <p key={employee.id} className="text-sm font-medium break-words">
                  Possible duplicate: {employee.full_name}
                  {employee.employee_id && ` (${employee.employee_id})`} is already in {employee.project.name}. If this is
                  the same person,{" "}
                  <a href={`/employees/${employee.id}`} className="text-accent underline">
                    add the email above to their record
                  </a>{" "}
                  instead. That links them and closes this request.
                </p>
              ))}
              <ApproveForm
                id={request.profile_id}
                projects={projects.data}
                initial={{
                  full_name: request.full_name,
                  employee_id: request.employee_id ?? "",
                  project_id: request.project_id,
                  start_date: "",
                }}
              />
              <RejectForm id={request.profile_id} name={request.full_name} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
