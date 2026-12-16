type Env = Record<string, string | undefined>;

/**
 * Stops a build that would connect a preview to the production database, or
 * production to any other database. A local Supabase is always allowed; a
 * hosted one only when Vercel says which environment is being built.
 */
export function checkDeploymentTarget(env: Env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const hostname = url ? new URL(url).hostname : undefined;
  if (!env.VERCEL_ENV && (!hostname || ["127.0.0.1", "localhost"].includes(hostname))) return;

  const target = env.VERCEL_ENV;
  if (target !== "preview" && target !== "production") {
    throw new Error(
      "A hosted Supabase project can only be used from Vercel. If this is Vercel, turn on " +
        "'Enable access to System Environment Variables' in the project's Environment Variables settings.",
    );
  }

  const productionRef = env.PRODUCTION_SUPABASE_PROJECT_REF?.trim();
  if (!productionRef || !hostname) {
    throw new Error(
      "Set PRODUCTION_SUPABASE_PROJECT_REF and NEXT_PUBLIC_SUPABASE_URL in Vercel for both Production and Preview.",
    );
  }

  const usesProduction = hostname.split(".")[0] === productionRef;
  if (target === "preview" && usesProduction) {
    throw new Error("Preview deployments must not use the production Supabase project.");
  }
  if (target === "production" && !usesProduction) {
    throw new Error("The production deployment must use the production Supabase project.");
  }
}
