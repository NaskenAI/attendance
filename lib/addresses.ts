type Params = Record<string, string | string[] | undefined>;

/** An address with the parameters that have a single value. */
export function withParams(path: string, params: Params) {
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  ).toString();
  return query ? `${path}?${query}` : path;
}

/**
 * Where an old address with "?project=" lives now, with its other parameters.
 * Null when it names no project. The new page decides whether the id is real.
 */
export function movedToProject({ project, ...rest }: Params, tab: string) {
  return typeof project === "string" && project !== "" && project !== "all"
    ? withParams(`/projects/${encodeURIComponent(project)}/${tab}`, rest)
    : null;
}

/** The parameters that have a single value, for a form that keeps them. */
export function singleParams(params: Params): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * An employee's reviews and weekly reports are tabs of their project now. Links the database still
 * makes with the old addresses are moved here, so nobody goes through a redirect for them.
 */
export function movedAddress(href: string) {
  return href.replace(/^\/my\/(reviews|reports)(?=$|[/?#])/, "/my/project/$1");
}
