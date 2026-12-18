import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ButtonLink } from "@/components/button-link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { summaryTables, type LeaverSummary } from "@/lib/leaver-summary";
import { createClient } from "@/lib/supabase/server";
import { EraseDetails } from "./erase-details";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Leaver summary" };

/** Everything recorded about someone who left, for experience letters and internship certificates. */
export default async function LeaverSummaryPage({ params }: PageProps<"/employees/[employeeId]/summary">) {
  const profile = await requireAdmin();
  const id = z.uuid().safeParse((await params).employeeId);
  if (!id.success) notFound();
  const { data, error } = await (await createClient()).rpc("leaver_summary", { p_employee_id: id.data });
  if (error) throw new Error("Could not load the summary", { cause: error });
  if (!data) notFound();
  const { data: work } = await (await createClient()).rpc("leaver_work", { p_employee_id: id.data });
  const summary = { ...(data as unknown as LeaverSummary), work: (work ?? undefined) as LeaverSummary["work"] };
  const { person } = summary;

  return (
    <>
      <PageHeader
        title={`Leaver summary: ${person.name}`}
        crumbs={[
          { href: "/employees?show=archived", label: "People" },
          { href: `/employees/${person.id}`, label: person.name },
        ]}
        description={
          person.last_day
            ? `Started on ${formatDay(person.start_date)}, last working day ${formatDay(person.last_day)}.`
            : `Started on ${formatDay(person.start_date)}. Not marked as left.`
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PrintButton />
            <ButtonLink href={`/employees/${person.id}/summary/download`} download>
              Download CSV files (zip)
            </ButtonLink>
          </div>
        }
      />
      {person.note && <p className="break-words whitespace-pre-line text-muted-foreground print:hidden">Private note: {person.note}</p>}
      {summaryTables(summary)
        .filter(({ name }) => name !== "person")
        .map(({ name, title, table }) => (
          <section key={name} className="space-y-3 break-inside-avoid-page">
            <h2 className="text-base font-medium">{title}</h2>
            {table.rows.length === 0 ? (
              <p className="flex items-center gap-2 text-muted-foreground">
                <FileText aria-hidden="true" className="size-4" />
                None recorded.
              </p>
            ) : (
              <DataTable
                caption={title}
                columns={table.columns.map((label) => ({ label }))}
                rows={table.rows.map((row, index) => ({ key: String(index), cells: row.map((cell) => cell ?? "") }))}
                footer={table.footer?.map((row) => row.map((cell) => cell ?? ""))}
              />
            )}
          </section>
        ))}
      {profile.role === "super_admin" && person.last_day && person.status === "archived" && !person.erased && (
        <section aria-label="Erase personal details now" className="max-w-xl space-y-3 border-t pt-6 print:hidden">
          <h2 className="text-base font-medium">Erase personal details now</h2>
          <p className="text-muted-foreground">
            For someone who asks to be erased. Their name, email, phone, notes, private items and time notes are removed, and they become a
            numbered former employee. Counts, hours and dates stay, so project history still adds up. This cannot be undone, and they can&apos;t
            be restored afterwards.
          </p>
          <EraseDetails id={person.id} name={person.name} />
        </section>
      )}
    </>
  );
}
