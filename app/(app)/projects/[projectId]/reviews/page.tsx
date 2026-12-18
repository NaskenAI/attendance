import { GitPullRequest } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PeriodPicker } from "@/app/(app)/reports/period-picker";
import { ButtonLink } from "@/components/button-link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ExportLinks } from "@/components/export-links";
import { HowThisPageWorks } from "@/components/how-this-page-works";
import { Person } from "@/components/person";
import { PullLink } from "@/components/pull-link";
import { ReviewGrid } from "@/components/review-grid";
import { SyncLine } from "@/components/sync-line";
import { canManage } from "@/lib/access";
import { requireProjectViewer } from "@/lib/auth";
import { zoneName } from "@/lib/dates";
import { isGitHubReady } from "@/lib/github";
import { getProject } from "@/lib/projects";
import { getLinkedAccounts, getNotConnected, getProjectPulls, getProjectReviews, getSyncState, listRepositories } from "@/lib/review-data";
import { isReportEmailReady } from "@/lib/report-emails";
import { requestOrigin } from "@/lib/request-origin";
import {
  formatLength,
  formatWait,
  githubIdsIn,
  outsideLabel,
  parsePullFilter,
  parseReviewPeriod,
  pullReport,
  pullStates,
  reviewPeriods,
  reviewReport,
  reviewSentence,
  type Reviewer,
  type ReviewerRow,
  type ReviewReport,
} from "@/lib/reviews";
import { startSync } from "@/lib/sync-reviews";
import { NotConnected } from "./not-connected";
import { PullFilters } from "./pull-filters";
import { PullTable } from "./pull-table";

export const metadata: Metadata = { title: "Reviews" };

/** More than this makes a long page, so the rest waits for a click. */
const SHOWN = 50;

export default async function ProjectReviewsPage({ params, searchParams }: PageProps<"/projects/[projectId]/reviews">) {
  await requireProjectViewer();
  const project = await getProject((await params).projectId);
  // Someone who can only view the project sees all of it, without the buttons that start a sync.
  const manager = await canManage(project.id);
  const query = await searchParams;
  const choice = parseReviewPeriod(query);
  const filter = parsePullFilter(query);
  const repositories = await listRepositories(project.id);
  if (repositories.length === 0) {
    return (
      <EmptyState
        icon={GitPullRequest}
        text="This project has no GitHub repositories yet"
        action={manager && <ButtonLink href={`/projects/${project.id}/settings`}>Add a repository</ButtonLink>}
      />
    );
  }
  // Starts before the state is read, so the page can say that it is updating.
  await startSync(repositories);
  const ready = isGitHubReady();
  const [state, pullData, data, notConnected, origin] = await Promise.all([
    getSyncState(repositories),
    getProjectPulls(project.id, choice),
    getProjectReviews(project.id, choice),
    ready ? getNotConnected(project.id) : [],
    requestOrigin(),
  ]);
  const linked = await getLinkedAccounts(project.id, githubIdsIn(data, pullData));
  const { pulls, people, merges } = pullReport(pullData, filter, linked);
  const report = reviewReport(data, linked);
  // Accounts nobody in the app has connected, by username, from anything in the period.
  const unlinked = [...new Set([...people, ...report.rows].filter(({ unlinked }) => unlinked).map(({ name }) => name))].sort((a, b) =>
    a.localeCompare(b, "en"),
  );
  const path = `/projects/${project.id}/reviews`;
  const exported = { project: project.id, ...choice };
  const defined = (values: Record<string, string | undefined>) =>
    Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const shown = query.all === "1" ? pulls : pulls.slice(0, SHOWN);

  return (
    <>
      <HowThisPageWorks part="projectReviews" />
      <div className="space-y-3">
        <PeriodPicker key={choice.period} choice={choice} options={reviewPeriods} path={path} keep={defined(filter)} />
        {ready ? (
          <SyncLine state={state} projectId={project.id} readOnly={!manager} />
        ) : (
          <p className="text-muted-foreground">GitHub isn&apos;t connected, so nothing new is read.</p>
        )}
      </div>
      {ready && (
        <NotConnected
          projectId={project.id}
          people={notConnected}
          unlinked={state.updatedAt ? unlinked : []}
          appUrl={origin}
          canRemind={manager && isReportEmailReady()}
        />
      )}
      {state.updatedAt && (
        <>
          <p className="max-w-[75ch] text-base">{reviewSentence(choice, data)}</p>
          <Section title="Each person" actions={<ExportLinks name="reviews" report="reviews" params={exported} />}>
            <PeopleTable rows={report.rows} />
          </Section>
          <Section
            title="Who reviewed whom"
            actions={report.grid.authors.length > 0 && <ExportLinks name="who reviewed whom" report="review-pairs" params={exported} />}
          >
            {report.grid.authors.length > 0 ? <ReviewGrid grid={report.grid} /> : <Nothing>No reviews in this period.</Nothing>}
          </Section>
          <Section title="Who merged whose PRs">
            {merges.authors.length > 0 ? <ReviewGrid grid={merges} kind="merges" /> : <Nothing>Nothing was merged in this period.</Nothing>}
          </Section>
          <MergedAndWaiting report={report} />
          <Section title="Pull requests">
            <PullFilters
              path={path}
              keep={defined(choice)}
              {...filter}
              people={people.map((who) => {
                const label = outsideLabel(who);
                return { value: who.key, label: label ? `${who.name} (${label.toLowerCase()})` : who.name };
              })}
              states={Object.entries(pullStates).map(([value, label]) => ({ value, label }))}
            />
            {shown.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground">Newest activity first. Times are in {zoneName(pullData.timezone)}.</p>
                <PullTable pulls={shown} timeZone={pullData.timezone} />
              </>
            ) : (
              <Nothing>No pull requests match. Choose another period, person or state.</Nothing>
            )}
            {shown.length < pulls.length && (
              <Link href={`${path}?${new URLSearchParams({ ...defined(choice), ...defined(filter), all: "1" })}`} scroll={false} className="link">
                Show all {pulls.length} pull requests
              </Link>
            )}
          </Section>
        </>
      )}
    </>
  );
}

function MergedAndWaiting({ report: { mergers, stale } }: { report: ReviewReport }) {
  return (
    <>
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

function Name({ who }: { who: Reviewer }) {
  const label = outsideLabel(who);
  return (
    <Person name={who.name}>
      <span className="font-medium">{who.name}</span>
      {label && <span className="block text-xs text-muted-foreground">{label}</span>}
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
        { label: "Waiting on them", numeric: true, sort: "desc", help: "Pull requests that asked this person for a review and still have none from them." },
        { label: "Median time to review", sort: "asc", help: "The middle time between being asked and reviewing, so one slow review doesn't skew it." },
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
