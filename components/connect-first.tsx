import { SubmitButton } from "@/components/button";
import { connectMyGitHub } from "@/app/(employee)/my/github/actions";
import type { GitHubReturnPage } from "@/lib/github-return";

/** For employees whose GitHub account is not known yet. Connects from where they are, and comes back there. */
export function ConnectFirst({ why, back }: { why: string; back: GitHubReturnPage }) {
  return (
    <form action={connectMyGitHub} className="max-w-xl space-y-3 rounded-lg border bg-card p-4">
      <input type="hidden" name="return" value={back} />
      <p>
        Connect your GitHub account so your commits, pull requests and reviews count under your name. You&apos;ll approve it on GitHub;
        nothing is posted for you. {why}
      </p>
      <SubmitButton pendingLabel="Opening GitHub…">Connect GitHub</SubmitButton>
    </form>
  );
}

/** The result of connecting, on the page they came back to. */
export function GitHubResultMessage({ message }: { message: string | null }) {
  return message ? (
    <p role="status" className="font-medium">
      {message}
    </p>
  ) : null;
}
