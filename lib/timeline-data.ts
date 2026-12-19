import "server-only";
import { movedAddress } from "@/lib/addresses";
import { createClient } from "@/lib/supabase/server";
import type { Range } from "@/lib/time";
import type { Item } from "@/lib/timeline";

/** Everything the viewer may see between two days, in their own timezone. */
export async function getTimeline({ from, to }: Range) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("timeline", { p_from: from, p_to: to });
  if (error || !data) throw new Error("Could not load the timeline", { cause: error });
  // An employee's meeting leads to their project, not to their attendance; reports to the project's tab.
  return (data as unknown as { items: Item[] }).items.map((item) => ({
    ...item,
    link: item.link === "/my/attendance" ? "/my/project" : item.link && movedAddress(item.link),
  }));
}

/** When the viewer's calendar link was made, or null when they have none. */
export async function getCalendarLink() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("calendar_link");
  if (error) throw new Error("Could not load your calendar link", { cause: error });
  return data;
}
