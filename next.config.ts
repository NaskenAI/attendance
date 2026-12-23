import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";
import { checkDeploymentTarget } from "./lib/deployment-target";
import { guidePages } from "./lib/guide";
import { oneAddress } from "./lib/one-address";

checkDeploymentTarget(process.env);

/** "Last updated" for each guide page: its file's last commit when git can tell, otherwise the build date. */
function guideDates() {
  const built = new Date().toISOString().slice(0, 10);
  return Object.fromEntries(
    guidePages.map(({ slug, file }) => {
      try {
        const date = execFileSync("git", ["log", "-1", "--format=%cs", "--", `docs/guide/${file}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
        return [slug, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : built];
      } catch {
        return [slug, built];
      }
    }),
  );
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { GUIDE_DATES: JSON.stringify(guideDates()) },
  // The guide is read from docs/guide/ when a page is shown, so the files go with the deployment.
  outputFileTracingIncludes: { "/knowledge/guide/*": ["./docs/guide/**/*"] },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async redirects() {
    // Temporary, so a browser never keeps the answer for good.
    return [
      ...oneAddress(process.env.APP_URL),
      { source: "/my/files", destination: "/my/project/files", permanent: false },
      // An employee's reviews and weekly reports moved into their project. Old links and emails still work.
      { source: "/my/reviews/:path*", destination: "/my/project/reviews/:path*", permanent: false },
      { source: "/my/reports/:path*", destination: "/my/project/reports/:path*", permanent: false },
      { source: "/admins/:path*", destination: "/managers/:path*", permanent: false },
      // Reports had a Time tab. Time is private to each person now.
      { source: "/reports/time", destination: "/reports", permanent: false },
      { source: "/reports/time/:path*", destination: "/reports", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
