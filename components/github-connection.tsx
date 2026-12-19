import { SubmitButton } from "@/components/button";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { getMyGitHub } from "@/lib/activity-data";
import { isGitHubReady } from "@/lib/github";
import type { GitHubReturnPage } from "@/lib/github-return";
import { connectMyGitHub } from "@/app/(employee)/my/github/actions";

/**
 * An employee's GitHub connection: connect, who it is, and disconnect. On their project's Reviews tab and
 * under Connected accounts in Settings; connecting comes back to the page it started from. The page shows
 * the result of connecting.
 */
type Props = {
  back: GitHubReturnPage;
  /** Inside a section of its own, as in Settings: a smaller heading and no rule above. */
  nested?: boolean;
  /** What to say when there is nothing to connect to yet. Without it, nothing shows. */
  empty?: string;
};

export async function GitHubConnection({ back, nested = false, empty }: Props) {
  const github = await getMyGitHub();
  const ready = isGitHubReady();
  if (!github || (!github.login && github.repositories.length === 0)) return empty ? <p className="text-muted-foreground">{empty}</p> : null;
  const Heading = nested ? "h3" : "h2";

  return (
    <section id="github" className={nested ? "scroll-mt-4 space-y-3" : "max-w-xl scroll-mt-4 space-y-3 border-t pt-6"}>
      <Heading className="text-base font-medium">GitHub</Heading>
      {github.login ? (
        <>
          <p className="break-words">
            Connected as <strong>{github.login}</strong>
          </p>
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>Commits made with an email that isn&apos;t on your GitHub account won&apos;t appear.</p>
            <p>
              To fix that, run <code>git config user.email</code> in your project to see the email you use. Then add it
              on GitHub under{" "}
              <a
                href="https://github.com/settings/emails"
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                Settings &gt; Emails
              </a>
              . Past commits then count as yours too.
            </p>
          </div>
        </>
      ) : ready ? (
        <form action={connectMyGitHub} className="space-y-2">
          <input type="hidden" name="return" value={back} />
          <p className="text-muted-foreground">
            Connect your account to add your commits, pull requests and reviews to your weekly reports. GitHub tells this
            app your username and account number, and nothing is posted for you.
          </p>
          <SubmitButton pendingLabel="Opening GitHub…">Connect GitHub</SubmitButton>
        </form>
      ) : (
        <p className="text-muted-foreground">GitHub isn&apos;t connected. A manager has to set it up for this app first.</p>
      )}
      {github.repositories.length > 0 && (
        <p className="text-xs text-muted-foreground break-words">Repositories read for your project: {github.repositories.join(", ")}</p>
      )}
      {github.login && <DisconnectGitHub employeeId={github.employee_id} />}
    </section>
  );
}
