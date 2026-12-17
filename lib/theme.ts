/** What a person can choose. The cookie holds one of these keys. */
export const themes = { light: "Light", dark: "Dark", system: "Match my device" } as const;
export type Theme = keyof typeof themes;

export const THEME_COOKIE = "theme";

/** No cookie, or anything unknown in it, means light. */
export const parseTheme = (value: unknown): Theme =>
  typeof value === "string" && Object.hasOwn(themes, value) ? (value as Theme) : "light";

/** The page colours in app/globals.css, for the browser's own bars. A test compares them. */
export const pageColours = { light: "#F7F8FA", dark: "#111418" };
