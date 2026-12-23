// The database on this computer, for development and tests. It holds made-up data only.
// Usage: node scripts/local-database.mts start | stop | reset
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrate, setLoginRole } from "./database.mts";
import { localPath as path, localSettings, OWNER_URL } from "./local-settings.mts";

const compose = (...args: string[]) =>
  execFileSync("docker", ["compose", "-f", path("compose.yaml"), ...args], {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, PUBLIC_KEYS: localSettings().public_keys },
  });

async function start() {
  compose("up", "--detach", "--wait", "postgres");
  const client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  const { rowCount } = await client.query("select 1 from pg_roles where rolname = 'authenticator'");
  if (!rowCount) await client.query(readFileSync(path("local-roles.sql"), "utf8"));
  await migrate(client);
  // The one row a migration on Supabase added. A hosted database gets it with the real data.
  await client.query("insert into public.retention_settings (id) values (true) on conflict do nothing");
  await setLoginRole(client, "local");
  await client.end();
  compose("up", "--detach", "api");
  for (let tries = 0; tries < 60; tries += 1) {
    if (await fetch("http://127.0.0.1:55431/").then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The API did not start. See: docker compose -f db/compose.yaml logs api");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === "reset") compose("down", "--volumes");
  if (command === "stop") compose("down");
  else if (command === "start" || command === "reset") {
    await start();
    // Read by `npm run dev` only, ahead of .env.local, so development never reaches a hosted database by accident.
    const values = Object.entries({ ...localSettings().env, APP_URL: "http://localhost:3000" });
    writeFileSync(".env.development.local", values.map(([name, value]) => `${name}="${value.trim().replaceAll("\n", "\\n")}"\n`).join(""), { mode: 0o600 });
    console.log("The local database is ready, and npm run dev will use it.");
  } else throw new Error("Use start, stop or reset");
}
