import { GitPullRequest } from "lucide-react";
import type { Metadata } from "next";
import { ConnectFirst, GitHubResultMessage } from "@/components/connect-first";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { SyncLine } from "@/components/sync-line";
import { getMyGitHub } from "@/lib/activity-data";
import { requireEmployee } from "@/lib/auth";
import { getMyAccount } from "@/lib/my-account";
import { getEmailsLeft } from "@/lib/email-data";
import { isGitHubReady } from "@/lib/github";
import { githubMessage } from "@/lib/github-return";
import { getReviewOptions, getSyncState } from "@/lib/review-data";
import { isReviewEmailReady } from "@/lib/review-requests";
import { syncForRequest } from "@/lib/sync-reviews";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Request a review" };

export default async function RequestReviewPage({ searchParams }: PageProps<"/my/project/reviews/request">) {
  await requireEmployee();
  const repositories = (await getMyGitHub())?.repositories ?? [];
  const usable = isGitHubReady() && repositories.length > 0;
  // A pull request opened a minute ago has to be in the list.
  await syncForRequest(repositories);
  const [state, options, emailsLeft] = await Promise.all([getSyncState(repositories), getReviewOptions(), getEmailsLeft()]);
  return (
    <div className="max-w-xl space-y-6">
      <PageHeader
        title="Request a review"
        crumbs={[{ href: "/my/project", label: (await getMyAccount()).project_name }, { href: "/my/project/reviews", label: "Reviews" }]}
        description="Asks teammates to review your pull request. They see it in the app, and by email once email is set up. Nothing changes on GitHub."
      />
      <GitHubResultMessage message={githubMessage((await searchParams).github)} />
      {!usable ? (
        <p className="text-muted-foreground">
          {isGitHubReady() ? "Your project has no GitHub repositories yet. A manager can add them." : "GitHub isn't connected. A manager has to set it up for this app first."}
        </p>
      ) : !options.connected ? (
        <ConnectFirst back="/my/project/reviews/request" why="Then your open pull requests are listed here." />
      ) : (
        <>
          <SyncLine state={state} />
          {options.pulls.length > 0 ? (
            <RequestForm {...options} emails_left={isReviewEmailReady() ? emailsLeft : null} />
          ) : (
            !state.syncing && <EmptyState icon={GitPullRequest} text="You have no open pull requests in this project's repositories" />
          )}
        </>
      )}
    </div>
  );
}
