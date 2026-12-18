/** The employee's own pages that connecting GitHub can return to. Anything else goes to My attendance. */
export const githubReturnPages = ["/my/reviews", "/my/reviews/request", "/my/attendance", "/my/project"] as const;
export type GitHubReturnPage = (typeof githubReturnPages)[number];

export const githubResults = {
  connected: "GitHub connected.",
  cancelled: "GitHub was not connected, because the request was not approved.",
  taken: "That GitHub account is already connected to another employee. Ask a manager to disconnect it there first.",
  failed: "GitHub was not connected. Try again.",
} as const;
export type GitHubResult = keyof typeof githubResults;

/** Only a page from the list, compared exactly. */
export function githubReturnPage(value: unknown): GitHubReturnPage {
  return githubReturnPages.find((page) => page === value) ?? "/my/attendance";
}

/** Where to send them with the result. The project home is served at the start page. */
export function githubResultAddress(page: GitHubReturnPage, result: GitHubResult) {
  if (page === "/my/attendance") return `/my/attendance?github=${result}#github`;
  return `${page === "/my/project" ? "/" : page}?github=${result}`;
}

/** The message for ?github=, or nothing for anything else. */
export function githubMessage(value: string | string[] | undefined) {
  return typeof value === "string" && Object.hasOwn(githubResults, value) ? githubResults[value as GitHubResult] : null;
}

/** What to tell someone who hasn't connected, with the app's own address. */
export const githubInstructions = (appUrl: string) =>
  `Sign in to the attendance app at ${appUrl}, open Reviews (or My attendance) and click "Connect GitHub". Approve it on GitHub. Your commits, pull requests and reviews will then count under your name.`;
