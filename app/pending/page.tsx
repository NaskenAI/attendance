import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { MessagePage } from "@/components/message-page";
import { SignOutButton } from "@/components/sign-out-button";
import { getViewer, homeFor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EmployeeRequestForm } from "./employee-form";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Waiting for approval" };

export default async function PendingPage({ searchParams }: PageProps<"/pending">) {
  const viewer = await getViewer();
  if (!viewer?.profile || viewer.profile.role !== "pending") redirect(homeFor(viewer));
  const { id, email, full_name, organisation, request_reason } = viewer.profile;

  const supabase = await createClient();
  const [request, projects] = await Promise.all([
    supabase
      .from("employee_requests")
      .select("full_name, employee_id, project_id, status, reject_reason")
      .eq("profile_id", id)
      .maybeSingle(),
    supabase.rpc("projects_to_join"),
  ]);
  if (request.error || projects.error) {
    throw new Error("Could not load your request", { cause: request.error ?? projects.error });
  }
  const own = request.data;

  if (own?.status === "open") {
    return (
      <Page title="Request sent, waiting for approval">
        <p className="break-words text-muted">
          You are signed in as {email}. An admin will check these details before you can see your attendance.
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted">
          <dt>Name</dt>
          <dd>{own.full_name}</dd>
          <dt>Employee ID</dt>
          <dd>{own.employee_id ?? "Not given"}</dd>
          <dt>Project</dt>
          <dd>{projects.data.find((project) => project.id === own.project_id)?.name ?? "No longer active"}</dd>
        </dl>
      </Page>
    );
  }

  const { as } = await searchParams;
  if (as === "employee") {
    return (
      <Page title="I'm an employee">
        <p className="break-words text-muted">
          Your email, {email}, comes from Google and is sent with this request. An admin checks it before you can see your
          attendance.
        </p>
        {projects.data.length === 0 ? (
          <p>There are no active projects to join. Ask an admin to add one.</p>
        ) : (
          <EmployeeRequestForm
            projects={projects.data}
            initial={{
              full_name: own?.full_name ?? full_name ?? "",
              employee_id: own?.employee_id ?? "",
              project_id: own?.project_id ?? "",
            }}
          />
        )}
        <OtherChoice as="admin">Request admin access instead</OtherChoice>
      </Page>
    );
  }
  if (as === "admin" || organisation) {
    return (
      <Page title="Request received, waiting for approval">
        <p className="break-words text-muted">
          You are signed in as {email}. You can use the app once the administrator approves you. Tell them who you are:
        </p>
        <RequestForm
          initial={{
            full_name: full_name ?? "",
            organisation: organisation ?? "",
            request_reason: request_reason ?? "",
          }}
        />
        <OtherChoice as="employee">I&apos;m an employee instead</OtherChoice>
      </Page>
    );
  }
  return (
    <Page title="How will you use Attendance?">
      {own?.status === "rejected" && (
        <div role="status" className="space-y-1 rounded-lg border border-line bg-surface p-4">
          <p className="font-medium">Your employee request was not approved.</p>
          {own.reject_reason && <p className="break-words">Reason: {own.reject_reason}</p>}
          <p className="text-muted">You can correct it and ask again.</p>
        </div>
      )}
      <p className="break-words text-muted">You are signed in as {email}.</p>
      <div className="space-y-2">
        <ButtonLink href="/pending?as=employee">I&apos;m an employee</ButtonLink>
        <p className="text-sm text-muted">See your own attendance and write your reports.</p>
      </div>
      <div className="space-y-2">
        <ButtonLink href="/pending?as=admin">Request admin access</ButtonLink>
        <p className="text-sm text-muted">Take attendance and manage projects.</p>
      </div>
    </Page>
  );
}

function OtherChoice({ as, children }: { as: string; children: ReactNode }) {
  return (
    <Link href={`/pending?as=${as}`} className="inline-flex min-h-11 items-center text-accent underline">
      {children}
    </Link>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <MessagePage title={title}>
      {children}
      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
        <Link href="/" prefetch={false} className="flex min-h-11 items-center text-accent underline">
          Check again
        </Link>
        <SignOutButton />
      </div>
    </MessagePage>
  );
}
