import { SubmitButton } from "@/components/button";
import { DisconnectGitHub } from "@/components/disconnect-github";
import { getMyGitHub } from "@/lib/activity-data";
import { isGitHubReady } from "@/lib/github";
import { githubMessage } from "@/lib/github-return";
import { connectMyGitHub } from "../github/actions";


export async function GitHubSection({ result }: { result: string | string[] | undefined }) {
  const github = await getMyGitHub();
  const ready = isGitHubReady();
  if (!github || (!github.login && github.repositories.length === 0)) return null;
  const message = githubMessage(result);

  return (
    <section id="github" className="max-w-xl space-y-3 border-t pt-6">
      <h2 className="text-base font-medium">GitHub</h2>
      {message && (
        <p role="status" className="font-medium">
          {message}
        </p>
      )}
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
          <input type="hidden" name="return" value="/my/attendance" />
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
