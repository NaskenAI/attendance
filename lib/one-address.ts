/**
 * Sends pages opened at any other address of the site, such as the vercel.app one, to APP_URL. Sign-in works there
 * only: its cookies belong to one address, and Google sends everyone back to it. /api answers at every address, because
 * the daily job and the email service don't follow a redirect. Used by next.config.ts, so it is fixed by each build.
 */
export function oneAddress(appUrl: string | undefined) {
  if (!appUrl) return [];
  const { host, origin } = new URL(appUrl);
  return [
    {
      source: "/:path((?!api/|_next/).*)",
      // The host is compared as a pattern, and without its port.
      missing: [{ type: "host" as const, value: host.replace(/:\d+$/, "").replaceAll(".", "\\.") }],
      destination: `${origin}/:path`,
      // Temporary, so that no browser remembers it if the address changes.
      permanent: false,
    },
  ];
}
