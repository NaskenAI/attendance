type Person = { full_name: string; archived: boolean; moved?: boolean };

/** A name in a list, marked when the person is no longer on the project. */
export const shownName = ({ full_name, archived, moved }: Person) =>
  `${full_name}${moved ? " (moved)" : archived ? " (archived)" : ""}`;
