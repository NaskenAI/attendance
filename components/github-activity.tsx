import Link from "next/link";
import type { ReactNode } from "react";
import { CollectButton, Collecting } from "@/components/collect-activity";
import { activityCount, isEmpty, MAX_RETRIES, stateName, type Activity, type RepositoryActivity, type Summary } from "@/lib/activity";
import { getReportActivity } from "@/lib/activity-data";
import { formatDateTime } from "@/lib/dates";

type Props = { reportId: string; employeeId: string; viewer: "employee" | "admin"; timeZone: string; canRetry: boolean };

/** The GitHub snapshot under a submitted report, or why there is none. */
export async function GitHubActivity({ reportId, employeeId, viewer, timeZone, canRetry }: Props) {
  const { saved, ready, connected, hasRepositories, stuck } = await getReportActivity(reportId, employeeId, viewer);
  if (!saved && !hasRepositories) return null;

  const activity = saved?.activity as Activity | null | undefined;
  const summary = saved?.summary as Summary | null | undefined;
  const collecting = saved?.status === "collecting" && !stuck;
  const failed = saved?.status === "failed" || stuck;
  const canCollect = canRetry && ready && connected && hasRepositories && (saved?.retries ?? 0) < MAX_RETRIES;

  return (
    <section className="space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">GitHub activity</h2>
      {collecting && <Collecting />}
      {failed && (
        <p className="font-medium">
          Not collected. {activity ? "What was collected before is below." : "The report itself is saved."}
        </p>
      )}
      {!ready && !activity && <p className="text-muted-foreground">GitHub isn&apos;t connected.</p>}
      {ready && !connected && !activity && !collecting && (
        <p className="text-muted-foreground">
          {viewer === "admin" ? (
            "This employee has not connected their GitHub account."
          ) : (
            <>
              Your GitHub account is not connected.{" "}
              <Link href="/my/project/reviews#github" className="link">
                Connect it
              </Link>{" "}
              to add your activity to this report.
            </>
          )}
        </p>
      )}
      {activity && !collecting && (
        <>
          {summary && <SummaryList summary={summary} />}
          <ActivityList activity={activity} timeZone={timeZone} />
          {saved?.collected_at && (
            <p className="text-xs text-muted-foreground">Collected {formatDateTime(saved.collected_at, timeZone)}.</p>
          )}
        </>
      )}
      {canCollect && !collecting && (
        <CollectButton
          reportId={reportId}
          label={failed ? "Retry" : activity ? "Refresh GitHub activity" : "Collect GitHub activity"}
        />
      )}
      {saved && saved.retries >= MAX_RETRIES && !collecting && (
        <p className="text-xs text-muted-foreground">This report has been collected again {MAX_RETRIES} times, which is the limit.</p>
      )}
    </section>
  );
}

function GitHubLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="link">
      {children}
    </a>
  );
}

function SummaryList({ summary }: { summary: Summary }) {
  return (
    <div className="space-y-2 rounded-lg border bg-card p-4">
      <p className="text-xs text-muted-foreground">Summary written by AI from the GitHub activity below</p>
      <ul className="list-disc space-y-1 pl-5">
        {summary.bullets.map(({ text, sources }, index) => (
          <li key={index} className="break-words">
            {text}{" "}
            <span className="text-xs">
              (
              {sources.map(({ label, url }, position) => (
                <span key={url}>
                  {position > 0 && ", "}
                  <GitHubLink href={url}>{label}</GitHubLink>
                </span>
              ))}
              )
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActivityList({ activity, timeZone }: { activity: Activity; timeZone: string }) {
  const unreadable = activity.repositories.filter(({ readable }) => !readable);
  return (
    <div className="space-y-4">
      {isEmpty(activity) && <p className="text-muted-foreground">No activity was found for this week.</p>}
      {activity.repositories.map((repository) => (
        <Repository key={repository.name} repository={repository} timeZone={timeZone} />
      ))}
      {unreadable.length > 0 && (
        <p className="text-xs text-muted-foreground break-words">
          Could not be read: {unreadable.map(({ name }) => name).join(", ")}. A manager can see why on the project page.
        </p>
      )}
      {activity.cut.length > 0 && (
        <div className="text-xs text-muted-foreground">
          <p>Some activity was left out:</p>
          <ul className="list-disc pl-5 break-words">
            {activity.cut.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

type RepositoryProps = { repository: RepositoryActivity; timeZone: string };

function Repository({ repository, timeZone }: RepositoryProps) {
  const { name, commits, pulls, reviews, merges = [] } = repository;
  if (activityCount(repository) === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-medium break-words">{name}</h3>
      {pulls.length > 0 && (
        <List title="Pull requests">
          {pulls.map(({ number, title, state, events, url, merged_by_other }) => (
            <li key={number}>
              <GitHubLink href={url}>#{number}</GitHubLink> {title}{" "}
              <span className="text-xs text-muted-foreground">
                ({events.join(" and ")} this week{merged_by_other && ", merged by someone else"}, {stateName(state)} when collected)
              </span>
            </li>
          ))}
        </List>
      )}
      {commits.length > 0 && (
        <List title="Commits">
          {commits.map(({ id, message, branch, date, url }) => (
            <li key={id}>
              <GitHubLink href={url}>{id.slice(0, 7)}</GitHubLink> {message}{" "}
              <span className="text-xs text-muted-foreground">
                ({branch}, {formatDateTime(date, timeZone)})
              </span>
            </li>
          ))}
        </List>
      )}
      {reviews.length > 0 && (
        <List title="Reviews">
          {reviews.map(({ number, title, state, date, url }) => (
            <li key={`${number} ${date}`}>
              <GitHubLink href={url}>#{number}</GitHubLink> {title}{" "}
              <span className="text-xs text-muted-foreground">
                ({stateName(state)}, {formatDateTime(date, timeZone)})
              </span>
            </li>
          ))}
        </List>
      )}
      {merges.length > 0 && (
        <List title="Merged for someone else">
          {merges.map(({ number, title, date, url }) => (
            <li key={number}>
              <GitHubLink href={url}>#{number}</GitHubLink> {title}{" "}
              <span className="text-xs text-muted-foreground">({formatDateTime(date, timeZone)})</span>
            </li>
          ))}
        </List>
      )}
    </div>
  );
}

function List({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      <ul className="space-y-1 break-words">{children}</ul>
    </>
  );
}
