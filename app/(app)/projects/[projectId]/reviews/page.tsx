import { GitPullRequest } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { ButtonLink } from "@/components/button-link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ExportLinks } from "@/components/export-links";
import { Person } from "@/components/person";
import { PullLink } from "@/components/pull-link";
import { ReviewGrid } from "@/components/review-grid";
import { SyncLine } from "@/components/sync-line";
import { requireManager } from "@/lib/access";
import { isGitHubReady } from "@/lib/github";
import { getProject } from "@/lib/projects";
import { getProjectReviews, getSyncState, listRepositories } from "@/lib/review-data";
import {
  formatLength,
  formatWait,
  parseReviewPeriod,
  reviewPeriods,
  reviewReport,
  reviewSentence,
  type Reviewer,
  type ReviewerRow,
} from "@/lib/reviews";
import { startSync } from "@/lib/sync-reviews";

export const metadata: Metadata = { title: "Reviews" };

export default async function ProjectReviewsPage({ params, searchParams }: PageProps<"/projects/[projectId]/reviews">) {
  const project = await getProject((await params).projectId);
  await requireManager(project.id);
  const choice = parseReviewPeriod(await searchParams);
  const repositories = await listRepositories(project.id);
  if (repositories.length === 0) {
    return (
      <EmptyState
        icon={GitPullRequest}
        text="This project has no GitHub repositories yet"
        action={<ButtonLink href={`/projects/${project.id}/settings`}>Add a repository</ButtonLink>}
      />
    );
  }
  // Starts before the state is read, so the page can say that it is updating.
  await startSync(repositories);
  const [state, data] = await Promise.all([getSyncState(repositories), getProjectReviews(project.id, choice)]);
  const { rows, grid, mergers, stale } = reviewReport(data);
  const path = `/projects/${project.id}/reviews`;
  const exported = { project: project.id, ...choice };

  return (
    <>
      <div className="space-y-3">
        <PeriodPicker key={choice.period} choice={choice} options={reviewPeriods} path={path} />
        {isGitHubReady() ? (
          <SyncLine state={state} projectId={project.id} />
        ) : (
          <p className="text-muted-foreground">GitHub isn&apos;t connected, so nothing new is read.</p>
        )}
      </div>
      {state.updatedAt && (
        <>
          <p className="max-w-[75ch] text-base">{reviewSentence(choice, data)}</p>
          <Section title="Each person" actions={<ExportLinks name="reviews" report="reviews" params={exported} />}>
            <PeopleTable rows={rows} />
          </Section>
          <Section
            title="Who reviewed whom"
            actions={grid.authors.length > 0 && <ExportLinks name="who reviewed whom" report="review-pairs" params={exported} />}
          >
            {grid.authors.length > 0 ? <ReviewGrid grid={grid} /> : <Nothing>No reviews in this period.</Nothing>}
          </Section>
          <Section title="Merged by">
            {mergers.length > 0 ? (
              <div className="max-w-xl">
              <DataTable
                caption="Who merged pull requests"
                sorted={0}
                columns={[
                  { label: "Person", sort: "asc" },
                  { label: "Merged", numeric: true, sort: "desc" },
                  { label: "Without an approving review", numeric: true, sort: "desc" },
                ]}
                rows={mergers.map((who) => ({
                  key: who.key,
                  values: [who.name, who.total, who.unapproved],
                  cells: [
                    <Name key="name" who={who} />,
                    who.total,
                    who.unapproved > 0 ? <span key="unapproved" className="text-destructive">{who.unapproved}</span> : 0,
                  ],
                }))}
              />
              </div>
            ) : (
              <Nothing>Nothing was merged in this period.</Nothing>
            )}
          </Section>
          <Section title="Waiting more than 2 days for review">
            {stale.length > 0 ? (
              <DataTable
                caption="Open pull requests waiting for review"
                columns={[{ label: "Pull request" }, { label: "Author" }, { label: "Waiting" }]}
                rows={stale.map((pull) => ({
                  key: pull.url,
                  cells: [<PullLink key="pull" pull={pull} />, <Name key="author" who={pull.author} />, formatWait(pull.since)],
                }))}
              />
            ) : (
              <Nothing>No open pull request has waited that long.</Nothing>
            )}
          </Section>
        </>
      )}
    </>
  );
}

function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-base font-medium">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;

function Name({ who: { name, outside } }: { who: Reviewer }) {
  return (
    <Person name={name}>
      <span className="font-medium">{name}</span>
      {outside && <span className="block text-xs text-muted-foreground">Not on this project</span>}
    </Person>
  );
}

const states = { approved: "approved", changes_requested: "asked for changes", commented: "commented", dismissed: "dismissed" } as const;

function PeopleTable({ rows }: { rows: ReviewerRow[] }) {
  return (
    <DataTable
      caption="Reviews for each person"
      sorted={0}
      columns={[
        { label: "Person", sort: "asc" },
        { label: "Opened", numeric: true, sort: "desc" },
        { label: "Merged", numeric: true, sort: "desc" },
        { label: "Reviews given", sort: "desc" },
        { label: "Reviews received", numeric: true, sort: "desc" },
        { label: "Waiting on them", numeric: true, sort: "desc" },
        { label: "Median time to review", sort: "asc" },
      ]}
      rows={rows.map((row) => ({
        key: row.key,
        values: [row.name, row.opened, row.merged, row.given, row.received, row.waiting, row.response_seconds],
        cells: [
          <Name key="name" who={row} />,
          row.opened,
          row.merged,
          <span key="given">
            {row.given}
            {row.given > 0 && (
              <span className="block text-xs text-muted-foreground">
                {(Object.keys(states) as (keyof typeof states)[]).filter((state) => row[state] > 0).map((state) => `${row[state]} ${states[state]}`).join(", ")}
              </span>
            )}
          </span>,
          row.received,
          row.waiting ?? "",
          row.response_seconds === null ? <span key="time" className="text-muted-foreground">None</span> : formatLength(row.response_seconds),
        ],
      }))}
    />
  );
}
