type Sortable = { full_name: string; employee_id: string | null };

// "numeric" puts employee ID 2 before 10.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export const byName = (a: Sortable, b: Sortable) => collator.compare(a.full_name, b.full_name);

/** Employees without an ID go last, by name. */
export const byEmployeeId = (a: Sortable, b: Sortable) =>
  Number(a.employee_id === null) - Number(b.employee_id === null) ||
  collator.compare(a.employee_id ?? "", b.employee_id ?? "") ||
  byName(a, b);
