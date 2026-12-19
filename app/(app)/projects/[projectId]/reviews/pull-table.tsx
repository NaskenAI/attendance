import { DataTable } from "@/components/data-table";
import { PullLink } from "@/components/pull-link";
import { Status, type StatusTone } from "@/components/status";
import { formatMoment } from "@/lib/dates";
import { deliveryLabels, isProblem } from "@/lib/email-record";
import { pullStates, requestSources, type ListedPull, type PullState, type ReviewState } from "@/lib/reviews";

const stateTones: Record<PullState, StatusTone> = { open: "neutral", merged: "good", closed: "neutral" };
const answers: Record<ReviewState, { label: string; tone: StatusTone }> = {
  approved: { label: "approved", tone: "good" },
  changes_requested: { label: "asked for changes", tone: "warn" },
  commented: { label: "commented", tone: "neutral" },
  dismissed: { label: "review dismissed", tone: "neutral" },
};

/** Each pull request with who wrote, reviewed and merged it. */
export function PullTable({ pulls, timeZone }: { pulls: ListedPull[]; timeZone: string }) {
  return (
    <DataTable
      caption="Pull requests"
      columns={[
        { label: "Pull request" },
        { label: "Opened by" },
        { label: "State" },
        { label: "Reviewers", wide: true },
        { label: "Requests from this site", wide: true },
        { label: "Merged by" },
      ]}
      rows={pulls.map((pull) => ({
        key: pull.id,
        cells: [
          <PullLink key="pull" pull={pull} />,
          <WithTime key="author" time={formatMoment(pull.created_at, timeZone)}>
            {pull.author.name}
          </WithTime>,
          <Status key="state" tone={stateTones[pull.state]}>
            {pull.state === "open" && pull.draft ? "Open, draft" : pullStates[pull.state]}
          </Status>,
          pull.reviews.length > 0 ? (
            <ul key="reviews" className="space-y-1">
              {pull.reviews.map(({ who, state }) => (
                <li key={who.key}>
                  <Status tone={answers[state].tone}>
                    {who.name} {answers[state].label}
                  </Status>
                </li>
              ))}
            </ul>
          ) : (
            pull.state === "open" ? "None yet" : "None"
          ),
          pull.requests.length > 0 ? (
            <ul key="requests" className="space-y-1">
              {pull.requests.map(({ who, requested_at, email_status, source }) => (
                <li key={who.key}>
                  <WithTime time={`${requestSources[source]}, ${formatMoment(requested_at, timeZone)}`}>
                    {who.name}
                    {email_status !== "skipped" && isProblem(email_status) && (
                      <span className="text-destructive">: {deliveryLabels[email_status].label.toLowerCase()}</span>
                    )}
                  </WithTime>
                </li>
              ))}
            </ul>
          ) : (
            "None"
          ),
          pull.merger && pull.merged_at ? (
            <WithTime key="merged" time={formatMoment(pull.merged_at, timeZone)}>
              {pull.merger.name}
            </WithTime>
          ) : (
            ""
          ),
        ],
      }))}
    />
  );
}

const WithTime = ({ time, children }: { time: string; children: React.ReactNode }) => (
  <span className="block min-w-0 break-words">
    {children}
    <span className="block text-xs text-muted-foreground">{time.replace(/ ([ap]m)$/, "\u00a0$1")}</span>
  </span>
);
