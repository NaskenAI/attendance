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

/** The pages above anything about one person in a project. */
export const peopleCrumbs = ({ id, name }: { id: string; name: string }) => [
  { href: "/", label: "Projects" },
  { href: `/projects/${id}`, label: name },
  { href: `/projects/${id}/people`, label: "People" },
];
