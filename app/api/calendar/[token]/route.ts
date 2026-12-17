import { toICalendar } from "@/lib/ical";
import { hasSecretKey, readCalendarFeed } from "@/lib/privileged";

/** Calendar programs read this without signing in. The address is the only key, so it can be replaced or turned off. */
export async function GET(_request: Request, { params }: RouteContext<"/api/calendar/[token]">) {
  const token = (await params).token.replace(/\.ics$/, "");
  const items = hasSecretKey() && /^[0-9a-f]{64}$/.test(token) ? await readCalendarFeed(token) : null;
  if (!items) return new Response("This calendar link has been turned off or replaced.\n", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(toICalendar(items), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="attendance.ics"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
