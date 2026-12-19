/**
 * Pages that moved in the redesign. Old addresses still work: from guide links, emails already sent and bookmarks.
 * Each old page redirects to its new place; the route check in tests/e2e/routes.spec.ts proves they still open.
 */

type Query = Record<string, string | string[] | undefined>;

/** "?a=1&b=2" with only the named parameters that are present, or "" with none. Extra ones are added first. */
export function keepQuery(query: Query, names: string[], extra: Record<string, string> = {}) {
  const kept = new URLSearchParams(extra);
  for (const name of names) {
    const value = query[name];
    if (typeof value === "string" && value) kept.set(name, value);
  }
  const text = kept.toString();
  return text ? `?${text}` : "";
}
