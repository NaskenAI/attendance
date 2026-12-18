import { Person } from "@/components/person";
import { githubInstructions } from "@/lib/github-return";
import { CopyInstructions, SendReminder } from "./not-connected-buttons";

type Props = {
  projectId: string;
  people: { id: string; name: string; has_email: boolean; reminded_today: boolean }[];
  /** GitHub usernames with activity in the period that nobody in the app has connected. */
  unlinked: string[];
  appUrl: string;
  /** Only editors, and only when email is set up. */
  canRemind: boolean;
};

/** Who still has to connect GitHub, and how to ask them. Hidden when everyone has. */
export function NotConnected({ projectId, people, unlinked, appUrl, canRemind }: Props) {
  if (people.length === 0 && unlinked.length === 0) return null;
  const instructions = githubInstructions(appUrl);
  return (
    <section aria-labelledby={people.length > 0 ? "not-connected" : undefined} className="space-y-3">
      {people.length > 0 && (
        <>
          <h2 id="not-connected" className="text-base font-medium">Not connected to GitHub yet ({people.length})</h2>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {people.map((person) => (
              <li key={person.id}>
                <Person name={person.name}>
                  <span className="font-medium">{person.name}</span>
                  {canRemind && (person.reminded_today || !person.has_email) && (
                    <span className="block text-xs text-muted-foreground">{person.reminded_today ? "Reminded today" : "No email to remind"}</span>
                  )}
                </Person>
              </li>
            ))}
          </ul>
          <p className="max-w-[75ch] rounded-lg border bg-card p-4">{instructions}</p>
          <div className="flex flex-wrap items-center gap-2">
            <CopyInstructions text={instructions} />
            {canRemind && <SendReminder projectId={projectId} due={people.filter((one) => one.has_email && !one.reminded_today).length} />}
          </div>
        </>
      )}
      {unlinked.length > 0 && (
        <p className="max-w-[75ch] break-words text-muted-foreground">
          GitHub accounts with activity here that aren&apos;t linked to anyone: {unlinked.join(", ")}. Each person links their own account by
          signing in, so ask them to connect.
        </p>
      )}
    </section>
  );
}
