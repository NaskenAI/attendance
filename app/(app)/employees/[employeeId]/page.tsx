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
import { createClient } from "@/lib/database/server";
import { updateEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { EmployeeDetails } from "./details";
import { MakeAdmin } from "./make-admin";
import { DeleteForm } from "./delete-form";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { MarkAsLeft } from "../../leavers/mark-as-left";
import { RestoreLeaver } from "../../leavers/restore-leaver";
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
        "id, full_name, employee_id, email, start_date, phone, notes, status, moved_to, moved_on, left_on, erased_at, project:projects!inner(id, name, timezone), leaver_notes(note)",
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
  const today = todayIn(employee.project.timezone);
  const lastDay = employee.left_on;
  // Managers and the owner, not tech leads.
  const isManager = profile.role === "admin" || profile.role === "super_admin";
  const note = employee.leaver_notes?.note;
  const leaving = lastDay && (
    <section className="max-w-xl space-y-2 rounded-lg border p-4">
      <h2 className="text-base font-medium">{lastDay < today ? "Left" : "Leaving"}</h2>
      <p>
        Last working day: {formatDay(lastDay)}. {lastDay < today ? "Their access has ended." : "Their access ends after that day."}
        {employee.erased_at && " Their personal details were removed."}
      </p>
      {note && <p className="break-words whitespace-pre-line text-muted-foreground">Private note: {note}</p>}
    </section>
  );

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
      actions={
        <>
          {lastDay && isManager && (
            <ButtonLink variant="outline" href={`/employees/${employee.id}/summary`}>
              Leaver summary
            </ButtonLink>
          )}
          <ButtonLink href={`/reports/employees/${employee.id}`}>Attendance history</ButtonLink>
        </>
      }
    />
  );
  const manages = await canManage(employee.project.id);
  if (isOwn || !manages || employee.moved_to) {
    return (
      <>
        {header}
        {isOwn && <p className="text-muted-foreground">This is your own record. Only a manager can change it.</p>}
        {moves}
        {leaving}
        <EmployeeDetails employee={employee} github={login} />
      </>
    );
  }

  const emails = await listPersonEmails(employee.id);
  const isOwner = profile.role === "super_admin";
  const deletable = isOwner && (await createClient().then((client) => client.rpc("can_delete_employee", { p_employee_id: employee.id }))).data === true;
  const canLeave = isManager && !archived && !lastDay;
  const markAsLeft = (
    <MarkAsLeft kind="employee" id={employee.id} name={employee.full_name} earliest={employee.start_date} today={today} />
  );
  return (
    <>
      {header}
      {(await searchParams).moved && <ToastFromAddress message={`${employee.full_name} moved to ${employee.project.name}`} />}
      {moves}
      {leaving}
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
      {canLeave && !(isOwner && !deletable) && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Leaving</h2>
          <p className="text-muted-foreground">For someone who stops working here. Everything they did is kept.</p>
          {markAsLeft}
        </section>
      )}
      {lastDay && isManager && !employee.erased_at && (
        <section className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Restore</h2>
          <p className="text-muted-foreground">For someone who joins again. They come back as the same person, with all their history.</p>
          <RestoreLeaver kind="employee" id={employee.id} name={employee.full_name} />
        </section>
      )}
      {!lastDay && (archived || !isLead) && (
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
      {isOwner && (
        <section aria-label="Delete permanently" className="max-w-xl space-y-3 border-t pt-6">
          <h2 className="text-base font-medium">Delete permanently</h2>
          {deletable ? (
            <>
              <p className="text-muted-foreground">
                For a record added by mistake. Nothing has been recorded for them yet, so nothing else is lost. It also removes their
                details from the audit log. This cannot be undone.
              </p>
              <DeleteForm id={employee.id} name={employee.full_name} />
            </>
          ) : (
            <>
              <p className="text-muted-foreground">
                Delete is only for records added by mistake. {employee.full_name} has attendance, reports, time, reviews or emails, so
                {lastDay ? " their record stays." : " mark them as left instead, which keeps all of it."}
              </p>
              {canLeave && markAsLeft}
            </>
          )}
        </section>
      )}
    </>
  );
}
