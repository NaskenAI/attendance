import { saveTheme } from "@/app/theme/actions";
import { themes } from "@/lib/theme";
import { getTheme } from "@/lib/theme-cookie";

/** A plain form, so it works before and without JavaScript. */
export async function ThemeChoice() {
  const theme = await getTheme();
  return (
    <form action={saveTheme} role="group" aria-label="Theme" className="flex flex-wrap gap-x-4">
      {Object.entries(themes).map(([value, label]) => (
        <button
          key={value}
          name="theme"
          value={value}
          aria-pressed={value === theme}
          className="min-h-9 cursor-pointer text-muted-foreground hover:text-foreground aria-pressed:font-medium aria-pressed:text-foreground pointer-coarse:min-h-11"
        >
          {label}
        </button>
      ))}
    </form>
  );
}
