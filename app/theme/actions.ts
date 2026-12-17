"use server";

import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

const YEAR = 365 * 24 * 60 * 60;

/** Keeps the chosen theme in this browser. Setting a cookie also redraws the page, so it applies at once. */
export async function saveTheme(formData: FormData) {
  const theme = parseTheme(formData.get("theme"));
  (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: YEAR, sameSite: "lax" });
}
