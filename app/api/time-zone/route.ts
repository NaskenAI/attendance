import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isTimeZone } from "@/lib/timezones";

/**
 * On first sign-in the browser sends its time zone here, which keeps it unless one was saved meanwhile. A route, not a
 * server action, so that it never holds up a link the person presses while it runs. It refreshes nothing.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer?.profile || viewer.profile.role === "pending") return new Response(null, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  const timezone = typeof body === "object" && body !== null && "timezone" in body ? body.timezone : null;
  if (typeof timezone !== "string" || !isTimeZone(timezone)) return new Response(null, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.from("time_settings").upsert({ timezone }, { onConflict: "profile_id", ignoreDuplicates: true });
  // A row made earlier for targets alone has no zone yet. Each person can only change their own row.
  const { error: empty } = error ? { error } : await supabase.from("time_settings").update({ timezone }).is("timezone", null);
  return new Response(null, { status: error || empty ? 500 : 204 });
}
