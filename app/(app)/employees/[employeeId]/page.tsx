import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ButtonLink } from "@/components/button-link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { updateEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { DeleteForm } from "./delete-form";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { StatusForm } from "./status-form";

export const metadata: Metadata = { title: "Edit employee" };

const signInNotes: Record<string, string> = {
  linked: "Signed in with Google. This account sees only this employee's own attendance.",
  waiting: "Has not signed in yet. The account is linked the first time they sign in with Google.",
  admin: "This email belongs to an admin. Admin access is kept, so the account is not linked to this employee.",
  revoked: "This email belongs to someone whose admin access was revoked, so they cannot sign in as an employee.",
};

export default async function EmployeePage({ params }: PageProps<"/employees/[employeeId]">) {
  const profile = await requireAdmin();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [{ data: employee, error }, signIn] = await Promise.all([
    supabase
      .from("employees")
      .select(
        "id, full_name, employee_id, email, start_date, phone, notes, status, github:github_accounts(login), project:projects!inner(id, name), attendance(count)",
      )
      .eq("id", id.data)
      .maybeSingle(),
    supabase.rpc("employee_sign_in", { p_employee_id: id.data }),
  ]);
  if (error || signIn.error) throw new Error("Could not load the employee", { cause: error ?? signIn.error });
  if (!employee) notFound();

  const archived = employee.status === "archived";
  const marks = employee.attendance[0]?.count ?? 0;

  return (
    <>
      <Link
        href={`/employees?project=${employee.project.id}`}
        className="inline-flex min-h-11 items-center break-words text-accent underline"
      >
        Back to {employee.project.name}
      </Link>
      <h1 className="text-2xl font-bold break-words">
        {employee.full_name}
        {archived && " (archived)"}
      </h1>
      <ButtonLink href={`/reports/employees/${employee.id}`}>Attendance history</ButtonLink>
      {signIn.data in signInNotes && (
        <p className="max-w-xl text-muted">
          <span className="font-medium text-text">Sign-in:</span> {signInNotes[signIn.data]}
        </p>
      )}
      <div className="max-w-xl space-y-2">
        <p className="text-muted">
          <span className="font-medium text-text">GitHub:</span>{" "}
          {employee.github
            ? `connected as ${employee.github.login}.`
            : "not connected. Only the employee can connect it, on their own page."}
        </p>
        {employee.github && <DisconnectGitHub employeeId={employee.id} />}
      </div>
      <EmployeeForm
        save={updateEmployee.bind(null, employee.id)}
        submitLabel="Save employee"
        initial={{
          full_name: employee.full_name,
          employee_id: employee.employee_id ?? "",
          email: employee.email ?? "",
          start_date: employee.start_date,
          phone: employee.phone ?? "",
          notes: employee.notes ?? "",
        }}
      />
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{archived ? "Restore employee" : "Archive employee"}</h2>
        <p className="text-muted">
          {archived
            ? "Puts the employee back on the active list."
            : "Takes the employee off the active list. Past attendance is kept, and you can restore them. If they sign in, their access ends straight away."}
        </p>
        <StatusForm id={employee.id} archived={archived} />
      </section>
      {profile.role === "super_admin" && (
        <section className="max-w-xl space-y-3 border-t border-line pt-5">
          <h2 className="text-lg font-semibold">Delete permanently</h2>
          <p className="text-muted">
            Deletes the employee and {marks === 1 ? "1 attendance mark" : `${marks} attendance marks`}, and removes
            their details from the audit log. This cannot be undone.
          </p>
          <DeleteForm id={employee.id} name={employee.full_name} />
        </section>
      )}
    </>
  );
}
