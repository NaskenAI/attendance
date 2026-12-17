type Sortable = { full_name: string };

// "numeric" puts employee ID 2 before 10.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export const byName = (a: Sortable, b: Sortable) => collator.compare(a.full_name, b.full_name);
