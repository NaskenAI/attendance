// Applies db/migrations, in order and each once, and sets up the role the app signs people in with.
// Hosted: npm run db:migrate, which reads DATABASE_URL_UNPOOLED and asks before touching the production branch.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const folder = fileURLToPath(new URL("../db/migrations/", import.meta.url));

/** Returns the files it applied. A failed file leaves nothing behind. */
export async function migrate(client: Pick<pg.Client, "query">) {
  await client.query(`create schema if not exists migrations;
    create table if not exists migrations.applied (name text primary key, applied_at timestamptz not null default now())`);
  const { rows } = await client.query<{ name: string }>("select name from migrations.applied");
  const applied = new Set(rows.map(({ name }) => name));
  const waiting = readdirSync(folder).filter((name) => name.endsWith(".sql") && !applied.has(name)).sort();
  for (const name of waiting) {
    await client.query("begin");
    try {
      await client.query(readFileSync(folder + name, "utf8"));
      await client.query("reset all");
      await client.query("insert into migrations.applied (name) values ($1)", [name]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw new Error(`${name} failed, and nothing in it was applied`, { cause: error });
    }
  }
  // Tells the API about new tables and functions.
  await client.query("notify pgrst, 'reload schema'");
  return waiting;
}

/** The role behind LOGIN_DATABASE_URL. It reaches the sign-in tables only, never the app's. Changes its password each time. */
export async function setLoginRole(client: Pick<pg.Client, "query">, password = randomBytes(24).toString("hex")) {
  if (!/^[0-9a-z]+$/i.test(password)) throw new Error("Use only letters and numbers in the password");
  const { rowCount } = await client.query("select 1 from pg_roles where rolname = 'attendance_login'");
  await client.query(`${rowCount ? "alter" : "create"} role attendance_login login noinherit password '${password}'`);
  await client.query(`alter role attendance_login set search_path = login;
    grant usage on schema login to attendance_login;
    grant select, insert, update, delete on all tables in schema login to attendance_login`);
  return password;
}

async function main() {
  const { DATABASE_URL_UNPOOLED: url, NEON_BRANCH: branch } = process.env;
  if (!url || !branch) throw new Error("Set DATABASE_URL_UNPOOLED and NEON_BRANCH, for example with: npx neon env pull");
  if (branch === "production" && process.argv[2] !== "--production") {
    throw new Error("This is the live database. Add --production if you mean it.");
  }
  const client = new pg.Client({ connectionString: url.replace("sslmode=require", "sslmode=verify-full") });
  await client.connect();
  try {
    const applied = await migrate(client);
    console.log(applied.length ? `Applied to ${branch}: ${applied.join(", ")}` : `${branch} is up to date.`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(error.message, error.cause ?? "");
    process.exitCode = 1;
  });
}
