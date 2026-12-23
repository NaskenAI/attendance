type Env = Record<string, string | undefined>;

const LOCAL = ["127.0.0.1", "localhost"];
/** The Neon endpoint in an address: "ep-example-123" for both the database (even its pooler) and its Data API. */
const endpointOf = (url: string) => new URL(url).hostname.split(".")[0].replace(/-pooler$/, "");

/**
 * Stops a build that would connect a preview to the production database, or
 * production to any other database, or that mixes two branches. A local
 * database is always allowed; Neon only when Vercel says which environment is
 * being built, or for the test branch on a developer's machine.
 */
export function checkDeploymentTarget(env: Env) {
  const urls = [env.DATA_API_URL, env.LOGIN_DATABASE_URL].flatMap((url) => url?.trim() || []);
  const target = env.VERCEL_ENV;
  const production = env.PRODUCTION_NEON_ENDPOINT?.trim();
  if (!target) {
    if (urls.every((url) => LOCAL.includes(new URL(url).hostname))) return;
    if (env.NEON_BRANCH && env.NEON_BRANCH !== "production") return;
    throw new Error(
      "The production database can only be used from Vercel. If this is Vercel, turn on " +
        "'Enable access to System Environment Variables' in the project's Environment Variables settings.",
    );
  }
  if (target !== "preview" && target !== "production") throw new Error(`Unknown Vercel environment: ${target}`);
  if (!production || urls.length < 2) {
    throw new Error("Set PRODUCTION_NEON_ENDPOINT, DATA_API_URL and LOGIN_DATABASE_URL in Vercel for both Production and Preview.");
  }
  const usesProduction = urls.map((url) => endpointOf(url) === production);
  if (target === "preview" && usesProduction.some(Boolean)) throw new Error("Preview deployments must not use the production database.");
  if (target === "production" && !usesProduction.every(Boolean)) throw new Error("The production deployment must use the production database.");
}
