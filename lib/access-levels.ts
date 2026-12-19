/** What an admin may do in a project. "none" has no row in the database. */
export const accessLevels = { none: "None", view: "View", manage: "Edit" } as const;
export type AccessChoice = keyof typeof accessLevels;

/** The hint behind the ⓘ wherever an access level is chosen. The guide says the same. */
export const accessHelp = "View lets someone see the project. Edit also lets them change it. None removes them. A tech lead can have only View on other projects.";
export const techLeadHelp = "A tech lead is an employee who helps run their own project, with View or Edit access to it. The Owner can also give them View on other projects.";
