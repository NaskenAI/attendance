/** The snapshot kept with a report. It never holds code, diffs or file names. */
export type Activity = {
  repositories: RepositoryActivity[];
  /** What was left out, in words. */
  cut: string[];
};

export type RepositoryActivity = {
  name: string;
  readable: boolean;
  commits: { id: string; message: string; branch: string; date: string; url: string }[];
  pulls: { number: number; title: string; state: string; events: string[]; url: string }[];
  reviews: { number: number; title: string; state: string; date: string; url: string }[];
};

export type Summary = { bullets: { text: string; sources: { label: string; url: string }[] }[] };

export const MAX_RETRIES = 5;

/** GitHub's own words, made readable. An unknown one is shown as it is. */
const stateNames: Record<string, string> = {
  OPEN: "open",
  MERGED: "merged",
  CLOSED: "closed",
  APPROVED: "approved",
  CHANGES_REQUESTED: "asked for changes",
  COMMENTED: "commented",
  DISMISSED: "dismissed",
};
export const stateName = (state: string) => stateNames[state] ?? state.toLowerCase();

export const isEmpty = ({ repositories }: Activity) =>
  repositories.every(({ commits, pulls, reviews }) => commits.length + pulls.length + reviews.length === 0);

/** "NaskenAI/attendance" from a name, or from an address pasted from the browser. */
export function parseRepository(text: string) {
  const name = text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");
  return /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/i.test(name) && !/\/\.{1,2}$/.test(name) ? name : null;
}
