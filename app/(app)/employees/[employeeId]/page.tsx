import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SubmitButton } from "@/components/button";
import { ButtonLink } from "@/components/button-link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { setEmployeeStatus, updateEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { DeleteForm } from "./delete-form";

export const metadata: Metadata = { title: "Edit employee" };

export default async function EmployeePage({ params }: PageProps<"/employees/[employeeId]">) {
  const profile = await requireAdmin();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const { data: employee, error } = await supabase
    .from("employees")
    .select("id, full_name, employee_id, email, phone, notes, status, project:projects!inner(id, name), attendance(count)")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throw new Error("Could not load the employee", { cause: error });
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
      <EmployeeForm
        save={updateEmployee.bind(null, employee.id)}
        submitLabel="Save employee"
        initial={{
          full_name: employee.full_name,
          employee_id: employee.employee_id ?? "",
          email: employee.email ?? "",
          phone: employee.phone ?? "",
          notes: employee.notes ?? "",
        }}
      />
      <section className="max-w-xl space-y-3 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{archived ? "Restore employee" : "Archive employee"}</h2>
        <p className="text-muted">
          {archived
            ? "Puts the employee back on the active list."
            : "Takes the employee off the active list. Past attendance is kept, and you can restore them."}
        </p>
        <form action={setEmployeeStatus.bind(null, employee.id, archived ? "active" : "archived")}>
          <SubmitButton variant="secondary">{archived ? "Restore employee" : "Archive employee"}</SubmitButton>
        </form>
      </section>
      {profile.role === "super_admin" && (
        <section className="max-w-xl space-y-3 border-t border-line pt-5">
          <h2 className="text-lg font-semibold">Delete permanently</h2>
          <p className="text-muted">
            Deletes the employee and {marks === 1 ? "1 attendance mark" : `${marks} attendance marks`}, and removes their
            details from the audit log. This cannot be undone.
          </p>
          <DeleteForm id={employee.id} name={employee.full_name} />
        </section>
      )}
    </>
  );
}
