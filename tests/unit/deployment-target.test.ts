import { describe, expect, it } from "vitest";
import { checkDeploymentTarget } from "@/lib/deployment-target";

const production = "https://prodref.supabase.co";
const preview = "https://previewref.supabase.co";
const env = (VERCEL_ENV: string, url?: string, ref: string | undefined = "prodref") => ({
  VERCEL_ENV,
  NEXT_PUBLIC_SUPABASE_URL: url,
  PRODUCTION_SUPABASE_PROJECT_REF: ref,
});

describe("checkDeploymentTarget", () => {
  it("accepts matching targets and local databases", () => {
    expect(() => checkDeploymentTarget(env("production", production))).not.toThrow();
    expect(() => checkDeploymentTarget(env("preview", preview))).not.toThrow();
    expect(() => checkDeploymentTarget({})).not.toThrow();
    expect(() => checkDeploymentTarget({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" })).not.toThrow();
  });

  it("stops a preview that points at production", () => {
    expect(() => checkDeploymentTarget(env("preview", production))).toThrow("must not use the production");
  });

  it("stops production pointing anywhere else", () => {
    expect(() => checkDeploymentTarget(env("production", preview))).toThrow("must use the production");
  });

  it("stops a hosted database when the environment is unknown", () => {
    expect(() => checkDeploymentTarget({ NEXT_PUBLIC_SUPABASE_URL: production })).toThrow("System Environment");
  });

  it("stops a build with missing settings", () => {
    expect(() => checkDeploymentTarget(env("preview", preview, ""))).toThrow("Set PRODUCTION_");
    expect(() => checkDeploymentTarget(env("preview"))).toThrow("Set PRODUCTION_");
  });
});
