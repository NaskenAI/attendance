import { NextResponse, type NextRequest } from "next/server";
import { addressToOpen } from "@/lib/one-address";
import { getAuth } from "@/lib/sign-in";

// The daily job, the email service and calendar programs have no session. Each proves who it is in its own way.
const publicPaths = ["/sign-in", "/privacy", "/auth", "/api/auth", "/api/cron", "/api/webhooks", "/api/calendar"];

/**
 * Keeps everyone at one address, refreshes the session cookie and sends signed-out visitors to sign-in.
 * This is a convenience only: pages, actions and the database check access.
 */
export async function updateSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const address = addressToOpen({ method: request.method, host: request.headers.get("host"), path: pathname }, process.env.APP_URL);
  // Temporary, so that no browser remembers it if the site's address changes.
  if (address) return NextResponse.redirect(`${address}${pathname}${search}`, 307);
  if (publicPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return NextResponse.next({ request });

  const { response: session, headers: fresh } = await getAuth().api.getSession({ headers: request.headers, returnHeaders: true });
  const signIn = request.nextUrl.clone();
  signIn.pathname = "/sign-in";
  signIn.search = "";
  const response = session ? NextResponse.next({ request }) : NextResponse.redirect(signIn);
  const cookies = fresh.getSetCookie();
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  // Stops shared caches from storing a response that sets a session.
  if (cookies.length > 0) response.headers.set("cache-control", "private, no-store");
  return response;
}
