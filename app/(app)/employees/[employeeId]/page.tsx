import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ButtonLink } from "@/components/button-link";
import { EmailRows } from "@/components/email-rows";
import { PageHeader } from "@/components/page-header";
import { ToastFromAddress } from "@/components/toast-from-address";
import { canManage, getOwnRecords, peopleCrumbs } from "@/lib/access";
import { getGitHubLogin } from "@/lib/activity-data";
import { requireProjectViewer } from "@/lib/auth";
import { formatDay, todayIn } from "@/lib/dates";
import { listPersonEmails } from "@/lib/email-data";
import { shownName } from "@/lib/person-name";
import { createClient } from "@/lib/supabase/server";
import { updateEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { EmployeeDetails } from "./details";
import { MakeAdmin } from "./make-admin";
import { DeleteForm } from "./delete-form";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { MoveEmployee } from "./move-employee";
import { StatusForm } from "./status-form";

export const metadata: Metadata = { title: "Employee" };

const signInNotes: Record<string, string> = {
  linked: "Signed in with Google. The account is linked to this employee.",
  waiting: "Has not signed in yet. The account is linked the first time they sign in with Google.",
  admin: "This email belongs to a manager. Manager access is kept, so the account is not linked to this employee.",
  revoked: "This email belongs to someone whose manager access was revoked, so they cannot sign in as an employee.",
};

/** Where they moved to or from. A project the viewer cannot see is not named. */
async function describeMoves(id: string, movedTo: string | null, movedOn: string | null) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .select("id, moved_to, moved_on, project:projects!inner(name)")
    .or(`moved_to.eq.${id}${movedTo ? `,id.eq.${movedTo}` : ""}`);
  if (error) throw new Error("Could not load where this person moved", { cause: error });
  const from = data.find(({ moved_to }) => moved_to === id);
  const to = data.find((record) => record.id === movedTo);
  if (!from && !movedTo) return null;
  return (
    <div className="space-y-1">
      {from && (
        <p>
          Moved here from{" "}
          <Link href={`/employees/${from.id}`} className="link">
            {from.project.name}
          </Link>{" "}
          on {formatDay(from.moved_on!)}.
        </p>
      )}
      {movedTo && (
        <p>
          Moved to{" "}
          {to ? (
            <Link href={`/employees/${to.id}`} className="link">
              {to.project.name}
            </Link>
          ) : (
            "another project"
          )}{" "}
          on {formatDay(movedOn!)}. What they did here before that day stays here, and cannot be changed or restored.
        </p>
      )}
    </div>
  );
}

export default async function EmployeePage({ params, searchParams }: PageProps<"/employees/[employeeId]">) {
  const profile = await requireProjectViewer();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [{ data: employee, error }, signIn, login, projects] = await Promise.all([
    supabase
      .from("employees")
      .select(
        "id, full_name, employee_id, email, start_date, phone, notes, status, moved_to, moved_on, project:projects!inner(id, name, timezone), attendance(count)",
      )
      .eq("id", id.data)
      .maybeSingle(),
    supabase.rpc("employee_sign_in", { p_employee_id: id.data }),
    getGitHubLogin(id.data),
    supabase.from("projects").select("id, name").eq("archived", false).order("name"),
  ]);
  if (error) throw new Error("Could not load the employee", { cause: error });
  // Before the other error: for someone in a hidden project, that one only says so.
  if (!employee) notFound();
  if (signIn.error || projects.error) throw new Error("Could not load the employee", { cause: signIn.error ?? projects.error });

  const archived = employee.status === "archived";
  const marks = employee.attendance[0]?.count ?? 0;

  const isOwn = (await getOwnRecords()).includes(employee.id);
  const isLead = profile.lead !== null;
  const isLinked = signIn.data === "linked";

  const movable = [];
  for (const other of projects.data) if (other.id !== employee.project.id && (await canManage(other.id))) movable.push(other);
  const moves = await describeMoves(employee.id, employee.moved_to, employee.moved_on);

  const header = (
    <PageHeader
      title={shownName({ ...employee, archived, moved: employee.moved_to !== null })}
      crumbs={await peopleCrumbs(employee.project)}
      description={signInNotes[signIn.data ?? ""]}
      actions={<ButtonLink href={`/reports/employees/${employee.id}`}>Attendance history</ButtonLink>}
    />
  );
  const manages = await canManage(employee.project.id);
  if (isOwn || !manages || employee.moved_to) {
    return (
      <>
        {header}
        {isOwn && <p className="text-muted-foreground">This is your own record. Only a manager can change it.</p>}
        {moves}
        <EmployeeDetails employee={employee} github={login} />
      </>
    );
  }

  const emails = await listPersonEmails(employee.id);
  return (
    <>
      {header}
      {(await searchParams).moved && <ToastFromAddress message={`${employee.full_name} moved to ${employee.project.name}`} />}
      {moves}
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
          {login
            ? `Connected as ${login}.`
            : "Not connected. Only the employee can connect it, on their own page."}
        </p>
        {login && <DisconnectGitHub employeeId={employee.id} />}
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
      {!archived && !isLead && movable.length > 0 && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Move to another project</h2>
          <p className="text-muted-foreground">
            They stay the same person, with the same sign-in and history. What they did here stays here.
          </p>
          <MoveEmployee
            id={employee.id}
            name={employee.full_name}
            project={employee.project.name}
            projects={movable}
            startDate={employee.start_date}
            today={todayIn(employee.project.timezone)}
          />
        </section>
      )}
      {profile.role === "super_admin" && !archived && signIn.data !== "admin" && signIn.data !== "revoked" && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Make manager</h2>
          <p className="text-muted-foreground">
            {isLinked
              ? "Moves them from employee to manager. Their record here is archived, with its attendance and reports."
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
            their details from the audit log.{moves && " Their records in the projects they moved from are deleted too."} Time they tracked stays in the project&apos;s totals. This cannot be undone.
          </p>
          <DeleteForm id={employee.id} name={employee.full_name} />
        </section>
      )}
    </>
  );
}
