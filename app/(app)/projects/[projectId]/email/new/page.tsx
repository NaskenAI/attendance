import { Users } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { requireManager } from "@/lib/access";
import { getEmailsLeft } from "@/lib/email-data";
import { isFormer, listEmployees } from "@/lib/employees";
import { getProject } from "@/lib/projects";
import { isTeamEmailReady } from "@/lib/team-email";
import { emailTeam } from "../actions";
import { EmailForm } from "./email-form";

export const metadata: Metadata = { title: "Email team" };

export default async function EmailTeamPage({ params }: PageProps<"/projects/[projectId]/email/new">) {
  const project = await getProject((await params).projectId);
  const profile = await requireManager(project.id);
  if (project.archived || !isTeamEmailReady()) notFound();
  const [employees, left] = await Promise.all([listEmployees(project.id), getEmailsLeft()]);
  // Someone past their last working day is not on the team, even before the daily job archives them.
  const active = employees.filter((employee) => !isFormer(employee));
  const people = active.flatMap(({ id, full_name, email }) => (email ? [{ id, name: full_name, email }] : [])).toSorted((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <div className="space-y-1">
        <h2 className="text-base font-medium">Email team</h2>
        <p className="max-w-[75ch] text-muted-foreground">
          Each person gets their own copy and can&apos;t see who else did. Replies are forwarded to {profile.email}.
        </p>
      </div>
      {people.length === 0 ? (
        <EmptyState icon={Users} text="Nobody on this project has an email address yet" />
      ) : (
        <EmailForm
          send={emailTeam.bind(null, project.id)}
          people={people}
          withoutEmail={active.filter(({ email }) => !email).map(({ full_name }) => full_name)}
          left={left}
        />
      )}
    </>
  );
}
