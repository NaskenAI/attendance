import { GitPullRequest } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { GitHubResultMessage } from "@/components/connect-first";
import { GitHubConnection } from "@/components/github-connection";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { PageTip } from "@/components/page-tip";
import { PullLink } from "@/components/pull-link";
import { ReviewOnGitHub } from "@/components/review-link";
import { Status, type StatusTone } from "@/components/status";
import { SyncLine } from "@/components/sync-line";
import { ToastFromAddress } from "@/components/toast-from-address";
import { MarkAllRead, Unread } from "@/components/unread";
import { getMyGitHub } from "@/lib/activity-data";
import { getUnread, getWaitingRequests } from "@/lib/attention-data";
import { requireEmployee } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { isGitHubReady } from "@/lib/github";
import { githubMessage } from "@/lib/github-return";
import { getMyReviews, getSyncState } from "@/lib/review-data";
import { type EmailProblem, emailProblems, formatWait, type MyReviews, requestSources, type ReviewState } from "@/lib/reviews";
import { startSync } from "@/lib/sync-reviews";

export const metadata: Metadata = { title: "Reviews" };

export default async function MyReviewsPage({ searchParams }: PageProps<"/my/project/reviews">) {
  await requireEmployee();
  const repositories = (await getMyGitHub())?.repositories ?? [];
  const ready = isGitHubReady();
  await startSync(repositories);
  const [state, reviews, { sent, github, email }] = await Promise.all([getSyncState(repositories), getMyReviews(), searchParams]);
  const emailProblem = typeof email === "string" && email in emailProblems ? emailProblems[email as EmailProblem] : null;
  const { connected, waiting, requests, given, received, merged } = reviews;
  const requestOf = new Map((await getWaitingRequests()).map(({ id, url }) => [url, id]));
  const unread = await getUnread("review_request", [...requestOf.values()]);
  const isNew = (url: string) => unread.has(requestOf.get(url) ?? "");
  const usable = ready && repositories.length > 0;

  return (
    <div className="space-y-6">
      {sent === "1" && <ToastFromAddress message={emailProblem ? `Review requested. ${emailProblem}` : "Review requested"} />}
      <PageHeader help="myReviews"
        level={2}
        title="Reviews"
        description="Pull requests that wait for your review, and those you asked others to review. The review itself happens on GitHub."
        actions={
          usable && (
            <ButtonLink href="/my/project/reviews/request" variant="default">
              Request a review
            </ButtonLink>
          )
        }
      />
      <GitHubResultMessage message={githubMessage(github)} />
      <PageTip id="reviews" />
      {!usable && (
        <p className="text-muted-foreground">
          {ready ? "Your project has no GitHub repositories yet. A manager can add them." : "GitHub isn't connected. A manager has to set it up for this app first."}
        </p>
      )}
      {/* Until they connect, the connection comes first; after, it waits at the bottom. */}
      {!connected && <GitHubConnection back="/my/project/reviews" />}
      {usable && <SyncLine state={state} />}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">Waiting for me</h2>
          <MarkAllRead kind="review_request" ids={[...requestOf.values()].filter((id) => unread.has(id))} />
        </div>
        {waiting.length > 0 ? (
          <DataTable
            caption="Waiting for my review"
            columns={[{ label: "Pull request" }, { label: "Asked by" }, { label: "Waiting" }, { label: "Review", hideLabel: true }]}
            rows={waiting.map((pull) => ({
              key: pull.url,
              cells: [
                <Unread key="pull" unread={isNew(pull.url)}>
                  <PullLink pull={pull} />
                </Unread>,
                <span key="from">
                  {pull.from}
                  <span className="block text-xs text-muted-foreground">{requestSources[pull.source]}</span>
                </span>,
                formatWait(pull.since),
                <ReviewOnGitHub key="review" href={pull.url} title={pull.title} requestId={requestOf.get(pull.url)} />,
              ],
            }))}
          />
        ) : (
          <EmptyState icon={GitPullRequest} text="No pull requests are waiting for you. When a teammate asks for your review, here or on GitHub, it shows here." />
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-base font-medium">My requests</h2>
        {requests.length > 0 ? (
          <MyRequests requests={requests} timeZone={reviews.timezone} />
        ) : (
          <EmptyState icon={GitPullRequest} text="You haven't asked anyone for a review yet" />
        )}
      </section>
      {connected && state.updatedAt && (
        <section className="space-y-2">
          <h2 className="text-base font-medium">My last 30 days</h2>
          <p>
            You gave {given} {given === 1 ? "review" : "reviews"}, received {received}, and {merged} of your pull requests{" "}
            {merged === 1 ? "was" : "were"} merged.
          </p>
        </section>
      )}
      {connected && <GitHubConnection back="/my/project/reviews" />}
    </div>
  );
}

const answers: Record<ReviewState, { label: string; tone: StatusTone }> = {
  approved: { label: "approved", tone: "good" },
  changes_requested: { label: "requested changes", tone: "warn" },
  commented: { label: "commented", tone: "neutral" },
  dismissed: { label: "review dismissed", tone: "neutral" },
};

function MyRequests({ requests, timeZone }: { requests: MyReviews["requests"]; timeZone: string }) {
  return (
    <DataTable
      caption="Reviews I asked for"
      columns={[{ label: "Pull request" }, { label: "Reviewers", wide: true }, { label: "Merged", wide: true }]}
      rows={requests.map((pull) => ({
        key: pull.url,
        cells: [
          <PullLink key="pull" pull={pull} />,
          <ul key="reviewers" className="space-y-2">
            {pull.reviewers.map((reviewer) => (
              <li key={reviewer.name + reviewer.requested_at}>
                <Answer reviewer={reviewer} open={pull.state === "open"} timeZone={timeZone} />
              </li>
            ))}
          </ul>,
          pull.merged_at ? (
            <span key="merged">
              By {pull.merged_by}
              <span className="block text-xs text-muted-foreground">{formatDateTime(pull.merged_at, timeZone)}</span>
            </span>
          ) : pull.state === "closed" ? (
            "Closed without merging"
          ) : (
            "Not yet"
          ),
        ],
      }))}
    />
  );
}

type AnswerProps = { reviewer: MyReviews["requests"][number]["reviewers"][number]; open: boolean; timeZone: string };

function Answer({ reviewer: { name, state, reviewed_at, requested_at, email_status, source }, open, timeZone }: AnswerProps) {
  if (state && reviewed_at) {
    const { label, tone } = answers[state];
    return (
      <>
        <Status tone={tone}>
          {name} {label}
        </Status>
        <span className="block pl-[15px] text-xs text-muted-foreground">{formatDateTime(reviewed_at, timeZone)}</span>
      </>
    );
  }
  const problem = email_status === "bounced";
  return (
    <>
      <Status tone={problem ? "danger" : "neutral"}>
        {name}: {problem ? "the email didn't arrive" : open ? "waiting" : "no review"}
      </Status>
      <span className="block pl-[15px] text-xs text-muted-foreground">
        {requestSources[source]}, {open ? `${formatWait(requested_at)} ago` : formatDateTime(requested_at, timeZone)}
      </span>
    </>
  );
}
