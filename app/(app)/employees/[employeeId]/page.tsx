import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ButtonLink } from "@/components/button-link";
import { EmailRows } from "@/components/email-rows";
import { PageHeader } from "@/components/page-header";
import { canManage, getOwnRecord, peopleCrumbs } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { listPersonEmails } from "@/lib/email-data";
import { createClient } from "@/lib/supabase/server";
import { updateEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { EmployeeDetails } from "./details";
import { MakeAdmin } from "./make-admin";
import { DeleteForm } from "./delete-form";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { StatusForm } from "./status-form";

export const metadata: Metadata = { title: "Employee" };

const signInNotes: Record<string, string> = {
  linked: "Signed in with Google. The account is linked to this employee.",
  waiting: "Has not signed in yet. The account is linked the first time they sign in with Google.",
  admin: "This email belongs to an admin. Admin access is kept, so the account is not linked to this employee.",
  revoked: "This email belongs to someone whose admin access was revoked, so they cannot sign in as an employee.",
};

export default async function EmployeePage({ params }: PageProps<"/employees/[employeeId]">) {
  const profile = await requireProjectViewer();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [{ data: employee, error }, signIn] = await Promise.all([
    supabase
      .from("employees")
      .select(
        "id, full_name, employee_id, email, start_date, phone, notes, status, github:github_accounts(login), project:projects!inner(id, name, timezone), attendance(count)",
      )
      .eq("id", id.data)
      .maybeSingle(),
    supabase.rpc("employee_sign_in", { p_employee_id: id.data }),
  ]);
  if (error) throw new Error("Could not load the employee", { cause: error });
  // Before the other error: for someone in a hidden project, that one only says so.
  if (!employee) notFound();
  if (signIn.error) throw new Error("Could not load the employee", { cause: signIn.error });

  const archived = employee.status === "archived";
  const marks = employee.attendance[0]?.count ?? 0;

  const isOwn = employee.id === (await getOwnRecord());
  const isLead = profile.lead !== null;
  const isLinked = signIn.data === "linked";

  const header = (
    <PageHeader
      title={archived ? `${employee.full_name} (archived)` : employee.full_name}
      crumbs={await peopleCrumbs(employee.project)}
      description={signInNotes[signIn.data ?? ""]}
      actions={<ButtonLink href={`/reports/employees/${employee.id}`}>Attendance history</ButtonLink>}
    />
  );
  if (isOwn || !(await canManage(employee.project.id))) {
    return (
      <>
        {header}
        {isOwn && <p className="text-muted-foreground">This is your own record. Only an admin can change it.</p>}
        <EmployeeDetails employee={employee} />
      </>
    );
  }

  const emails = await listPersonEmails(employee.id);
  return (
    <>
      {header}
      <EmployeeForm
        save={updateEmployee.bind(null, employee.id)}
        submitLabel="Save employee"
        lockEmail={isLead && isLinked}
        initial={{
          full_name: employee.full_name,
          employee_id: employee.employee_id ?? "",
          email: employee.email ?? "",
          start_date: employee.start_date,
          phone: employee.phone ?? "",
          notes: employee.notes ?? "",
        }}
      />
      <section className="max-w-xl space-y-3 border-t pt-6">
        <h2 className="text-base font-medium">GitHub</h2>
        <p className="text-muted-foreground">
          {employee.github
            ? `Connected as ${employee.github.login}.`
            : "Not connected. Only the employee can connect it, on their own page."}
        </p>
        {employee.github && <DisconnectGitHub employeeId={employee.id} />}
      </section>
      <section className="space-y-3 border-t pt-6">
        <h2 className="text-base font-medium">Emails</h2>
        {emails.length === 0 ? (
          <p className="text-muted-foreground">No emails with {employee.full_name} are recorded.</p>
        ) : (
          <EmailRows
            caption={`Emails with ${employee.full_name}`}
            emails={emails}
            timeZone={employee.project.timezone}
            conversations={`/projects/${employee.project.id}/email`}
          />
        )}
      </section>
      {profile.role === "super_admin" && !archived && signIn.data !== "admin" && signIn.data !== "revoked" && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Make admin</h2>
          <p className="text-muted-foreground">
            {isLinked
              ? "Moves them from employee to admin. Their record here is archived, with its attendance and reports."
              : "They have to sign in with Google as this employee first."}
          </p>
          {isLinked && <MakeAdmin id={employee.id} name={employee.full_name} project={employee.project.name} />}
        </section>
      )}
      {(archived || !isLead) && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">{archived ? "Restore employee" : "Archive employee"}</h2>
          <p className="text-muted-foreground">
            {archived
              ? "Puts the employee back on the active list."
              : "Takes the employee off the active list. Past attendance is kept, and you can restore them. If they sign in, their access ends straight away."}
          </p>
          <StatusForm id={employee.id} archived={archived} />
        </section>
      )}
      {profile.role === "super_admin" && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Delete permanently</h2>
          <p className="text-muted-foreground">
            Deletes the employee and {marks === 1 ? "1 attendance mark" : `${marks} attendance marks`}, and removes
            their details from the audit log. This cannot be undone.
          </p>
          <DeleteForm id={employee.id} name={employee.full_name} />
        </section>
      )}
    </>
  );
}
