import Link from "next/link";
import type { ReactNode } from "react";
import { CollectButton, Collecting } from "@/components/collect-activity";
import { isEmpty, MAX_RETRIES, stateName, type Activity, type RepositoryActivity, type Summary } from "@/lib/activity";
import { getReportActivity } from "@/lib/activity-data";
import { formatDateTime } from "@/lib/dates";

type Props = { reportId: string; employeeId: string; viewer: "employee" | "admin"; timeZone: string };

/** The GitHub snapshot under a submitted report, or why there is none. */
export async function GitHubActivity({ reportId, employeeId, viewer, timeZone }: Props) {
  const { saved, ready, connected, hasRepositories, stuck } = await getReportActivity(reportId, employeeId, viewer);
  if (!saved && !hasRepositories) return null;

  const activity = saved?.activity as Activity | null | undefined;
  const summary = saved?.summary as Summary | null | undefined;
  const collecting = saved?.status === "collecting" && !stuck;
  const failed = saved?.status === "failed" || stuck;
  const canCollect = ready && connected && hasRepositories && (saved?.retries ?? 0) < MAX_RETRIES;

  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h2 className="text-lg font-semibold">GitHub activity</h2>
      {collecting && <Collecting />}
      {failed && (
        <p className="font-medium">
          Not collected. {activity ? "What was collected before is below." : "The report itself is saved."}
        </p>
      )}
      {!ready && !activity && <p className="text-muted">GitHub isn&apos;t connected.</p>}
      {ready && !connected && !activity && !collecting && (
        <p className="text-muted">
          {viewer === "admin" ? (
            "This employee has not connected their GitHub account."
          ) : (
            <>
              Your GitHub account is not connected.{" "}
              <Link href="/my/attendance#github" className="text-accent underline">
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
            <p className="text-sm text-muted">Collected {formatDateTime(saved.collected_at, timeZone)}.</p>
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
        <p className="text-sm text-muted">This report has been collected again {MAX_RETRIES} times, which is the limit.</p>
      )}
    </section>
  );
}

function GitHubLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">
      {children}
    </a>
  );
}

function SummaryList({ summary }: { summary: Summary }) {
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
      <p className="text-sm text-muted">Summary written by AI from the GitHub activity below</p>
      <ul className="list-disc space-y-1 pl-5">
        {summary.bullets.map(({ text, sources }, index) => (
          <li key={index} className="break-words">
            {text}{" "}
            <span className="text-sm">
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
      {isEmpty(activity) && <p className="text-muted">No activity was found for this week.</p>}
      {activity.repositories.map((repository) => (
        <Repository key={repository.name} repository={repository} timeZone={timeZone} />
      ))}
      {unreadable.length > 0 && (
        <p className="text-sm text-muted break-words">
          Could not be read: {unreadable.map(({ name }) => name).join(", ")}. An admin can see why on the project page.
        </p>
      )}
      {activity.cut.length > 0 && (
        <div className="text-sm text-muted">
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

function Repository({ repository: { name, commits, pulls, reviews }, timeZone }: RepositoryProps) {
  if (commits.length + pulls.length + reviews.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold break-words">{name}</h3>
      {pulls.length > 0 && (
        <List title="Pull requests">
          {pulls.map(({ number, title, state, events, url }) => (
            <li key={number}>
              <GitHubLink href={url}>#{number}</GitHubLink> {title}{" "}
              <span className="text-sm text-muted">
                ({events.join(" and ")} this week, {stateName(state)} when collected)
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
              <span className="text-sm text-muted">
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
              <span className="text-sm text-muted">
                ({stateName(state)}, {formatDateTime(date, timeZone)})
              </span>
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
      <h4 className="text-sm font-medium text-muted">{title}</h4>
      <ul className="space-y-1.5 break-words">{children}</ul>
    </>
  );
}
