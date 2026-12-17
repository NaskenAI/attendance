import "server-only";
import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

export const getTheme = async () => parseTheme((await cookies()).get(THEME_COOKIE)?.value);
