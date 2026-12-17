/** What an admin may do in a project. "none" has no row in the database. */
export const accessLevels = { none: "None", view: "View", manage: "Manage" } as const;
export type AccessChoice = keyof typeof accessLevels;
