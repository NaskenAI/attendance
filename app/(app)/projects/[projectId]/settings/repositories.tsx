import { Suspense } from "react";
import { Status as StatusLine, type StatusTone } from "@/components/status";
import { checkRepositories, isGitHubReady, repositoryAdvice, type RepositoryStatus } from "@/lib/github";
import { createClient } from "@/lib/supabase/server";
import { AddRepository, RemoveRepository } from "./repository-forms";

const statuses: Record<RepositoryStatus, { label: string; tone: StatusTone }> = {
  readable: { label: "Readable", tone: "good" },
  "not-installed": { label: "App not installed on this repo", tone: "warn" },
  "not-found": { label: "Not found", tone: "danger" },
  unknown: { label: "Could not check", tone: "neutral" },
};

/** The GitHub repositories whose activity goes with this project's weekly reports. */
export async function Repositories({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_repositories")
    .select("id, full_name")
    .eq("project_id", projectId)
    .order("full_name");
  if (error) throw new Error("Could not load repositories", { cause: error });
  const ready = isGitHubReady();
  const checks = ready && data.length > 0 ? checkRepositories(data.map(({ full_name }) => full_name)) : null;

  return (
    <section className="max-w-xl space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">GitHub repositories</h2>
      <p className="text-muted-foreground">
        When an employee submits a weekly report, their commits, pull requests and reviews in these repositories are
        saved with it. The Reviews tab shows who opened, reviewed and merged pull requests here.
      </p>
      {!ready && <p className="font-medium">GitHub isn&apos;t connected. The README says how to set it up.</p>}
      {data.length > 0 && (
        <ul className="divide-y divide-row-line">
          {data.map(({ id, full_name }) => (
            <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium break-words">{full_name}</p>
                {checks && (
                  <Suspense fallback={<p className="text-xs text-muted-foreground">Checking…</p>}>
                    <Status name={full_name} checks={checks} />
                  </Suspense>
                )}
              </div>
              <RemoveRepository projectId={projectId} id={id} name={full_name} />
            </li>
          ))}
        </ul>
      )}
      <AddRepository projectId={projectId} />
    </section>
  );
}

async function Status({ name, checks }: { name: string; checks: ReturnType<typeof checkRepositories> }) {
  const status = (await checks).get(name) ?? "unknown";
  const { label, tone } = statuses[status];
  const advice = repositoryAdvice(name, status);
  return (
    <>
      <StatusLine tone={tone}>{label}</StatusLine>
      {advice && <p className="text-xs text-muted-foreground">{advice}</p>}
    </>
  );
}
