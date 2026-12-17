import { ButtonLink } from "@/components/button-link";

/** For employees whose GitHub account is not known yet. */
export function ConnectFirst({ why }: { why: string }) {
  return (
    <div className="max-w-xl space-y-3 rounded-lg border bg-card p-4">
      <p>
        Connect your GitHub account first. Choose &quot;Connect GitHub&quot; at the bottom of My attendance and approve it on GitHub. {why}
      </p>
      <ButtonLink href="/my/attendance#github">Open My attendance</ButtonLink>
    </div>
  );
}
