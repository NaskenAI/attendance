export type SortValue = string | number | null;
export type SortDirection = "asc" | "desc";

// "numeric" puts employee ID 2 before 10.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Compares two cells. Empty ones go last, whichever way the column is sorted. */
export function compareCells(a: SortValue, b: SortValue, direction: SortDirection) {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  const order = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
  return direction === "asc" ? order : -order;
}
