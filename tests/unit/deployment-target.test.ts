import { describe, expect, it } from "vitest";
import { checkDeploymentTarget } from "@/lib/deployment-target";

const urls = (endpoint: string, database = endpoint) => ({
  DATA_API_URL: `https://${endpoint}.apirest.c-1.us-east-1.aws.neon.tech/neondb/rest/v1`,
  LOGIN_DATABASE_URL: `postgresql://attendance_login:x@${database}-pooler.c-1.us-east-1.aws.neon.tech/neondb?sslmode=require`,
});
const env = (VERCEL_ENV: string, values: Record<string, string> = {}, PRODUCTION_NEON_ENDPOINT = "ep-live-1") => ({ VERCEL_ENV, PRODUCTION_NEON_ENDPOINT, ...values });

describe("checkDeploymentTarget", () => {
  it("accepts matching targets, local databases and a test branch", () => {
    expect(() => checkDeploymentTarget(env("production", urls("ep-live-1")))).not.toThrow();
    expect(() => checkDeploymentTarget(env("preview", urls("ep-test-2")))).not.toThrow();
    expect(() => checkDeploymentTarget({})).not.toThrow();
    expect(() => checkDeploymentTarget({ DATA_API_URL: "http://127.0.0.1:55431", LOGIN_DATABASE_URL: "postgresql://a:b@127.0.0.1:55432/postgres" })).not.toThrow();
    expect(() => checkDeploymentTarget({ ...urls("ep-test-2"), NEON_BRANCH: "migration-test" })).not.toThrow();
  });

  it("stops a preview that reaches production in either way", () => {
    expect(() => checkDeploymentTarget(env("preview", urls("ep-live-1")))).toThrow("must not use the production");
    expect(() => checkDeploymentTarget(env("preview", urls("ep-test-2", "ep-live-1")))).toThrow("must not use the production");
  });

  it("stops production pointing anywhere else, even in part", () => {
    expect(() => checkDeploymentTarget(env("production", urls("ep-test-2")))).toThrow("must use the production");
    expect(() => checkDeploymentTarget(env("production", urls("ep-live-1", "ep-test-2")))).toThrow("must use the production");
  });

  it("stops a hosted database when the environment is unknown or is the live branch", () => {
    expect(() => checkDeploymentTarget(urls("ep-live-1"))).toThrow("System Environment");
    expect(() => checkDeploymentTarget({ ...urls("ep-live-1"), NEON_BRANCH: "production" })).toThrow("System Environment");
  });

  it("stops a build with missing settings", () => {
    expect(() => checkDeploymentTarget(env("preview", urls("ep-test-2"), ""))).toThrow("Set PRODUCTION_");
    expect(() => checkDeploymentTarget(env("preview"))).toThrow("Set PRODUCTION_");
  });
});
