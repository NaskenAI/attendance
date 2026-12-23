// The addresses and keys of the database on this computer. Nothing here can reach a hosted one.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Every command that uses this runs from the top of the repository. */
export const localPath = (name: string) => join(process.cwd(), "db", name);
const settingsFile = localPath(".local/settings.json");
export const OWNER_URL = "postgresql://postgres:local@127.0.0.1:55432/postgres";

export type LocalSettings = {
  /** The owner's address, for tests to arrange data. The app never gets it. */
  owner_url: string;
  public_keys: string;
  /** What the app needs, by variable name. */
  env: Record<"DATA_API_URL" | "DATA_API_SIGNING_KEY" | "DATA_API_KEY_ID" | "LOGIN_DATABASE_URL" | "BETTER_AUTH_SECRET", string>;
};

/** Keys made for this computer the first time. They open nothing but the local database. */
export function localSettings(): LocalSettings {
  if (existsSync(settingsFile)) return JSON.parse(readFileSync(settingsFile, "utf8"));
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const settings: LocalSettings = {
    owner_url: OWNER_URL,
    public_keys: JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "local", alg: "ES256", use: "sig" }] }),
    env: {
      DATA_API_URL: "http://127.0.0.1:55431",
      DATA_API_SIGNING_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      DATA_API_KEY_ID: "local",
      LOGIN_DATABASE_URL: "postgresql://attendance_login:local@127.0.0.1:55432/postgres",
      BETTER_AUTH_SECRET: "only-for-the-local-database-0123456789",
    },
  };
  mkdirSync(localPath(".local"), { recursive: true });
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2), { mode: 0o600 });
  return settings;
}
