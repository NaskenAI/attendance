/**
 * Where to send someone who opened the site at another of its addresses, such as the vercel.app one, or null. Sign-in
 * works at APP_URL only: its cookies belong to one address, and Google sends everyone back there. Forms already on
 * the screen and /api stay where they are, because the daily job and the email service don't follow a redirect.
 */
export function addressToOpen(request: { method: string; host: string | null; path: string }, appUrl: string | undefined) {
  if (!appUrl || !request.host || !["GET", "HEAD"].includes(request.method)) return null;
  if (request.path === "/api" || request.path.startsWith("/api/")) return null;
  const app = new URL(appUrl);
  return request.host.toLowerCase() === app.host ? null : app.origin;
}
