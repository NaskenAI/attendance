// Copies everything from Supabase to an empty Neon branch, once. It only ever reads from Supabase.
//   node --env-file=.env.local scripts/move-data.mts check                         compares Supabase's schema with this repository's
//   node --env-file=.env.local scripts/move-data.mts backup                        saves a full backup and the rows to move
//   node --env-file=.env.local scripts/move-data.mts restore <branch> [--production] loads the newest backup and compares every table
//     --replace empties the branch first, and is refused on production once anyone has signed in there
//   node --env-file=.env.local scripts/move-data.mts late                          names tables changed on Supabase since the backup
// It needs SUPABASE_DB_URL: the Session pooler address in Supabase, under Connect. It prints counts, never anyone's data.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { OWNER_URL } from "./local-settings.mts";

const [command, branch, ...flags] = process.argv.slice(2);
/** Outside the repository, which is public. */
const backups = join(homedir(), "attendance-backups");
/** Supabase signs its database certificates itself. Its public certificate is in the dashboard's database settings. */
const certificate = join(backups, "supabase-ca.crt");
type Contents = Record<string, { rows: number; checksum: string }>;

async function open(connectionString: string, readOnly: boolean) {
  const client = new pg.Client({ connectionString, ...(readOnly ? { options: "-c default_transaction_read_only=on" } : {}) });
  await client.connect();
  if (readOnly) await client.query("set default_transaction_read_only = on");
  return client;
}

function supabaseUrl() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error("Set SUPABASE_DB_URL in .env.local");
  const address = new URL(url);
  if (address.port === "6543") throw new Error("Use the Session pooler (port 5432), not the Transaction pooler");
  if (["127.0.0.1", "localhost"].includes(address.hostname)) return url;
  // Proves that this is Supabase before the password is sent. Whatever the saved address says about it is replaced.
  for (const name of [...address.searchParams.keys()]) if (name.startsWith("ssl") || name === "uselibpqcompat") address.searchParams.delete(name);
  address.searchParams.set("sslmode", "verify-full");
  if (existsSync(certificate)) address.searchParams.set("sslrootcert", certificate);
  return address.toString();
}

/** The password goes through the environment, so it never shows in the list of running programs. */
function dump(url: string, ...args: string[]) {
  const { hostname, port, username, password, pathname, searchParams } = new URL(url);
  execFileSync("pg_dump", args, {
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      NODE_ENV: "production", PATH: process.env.PATH, PGHOST: hostname, PGPORT: port || "5432", PGUSER: decodeURIComponent(username), PGPASSWORD: decodeURIComponent(password),
      PGDATABASE: pathname.slice(1) || "postgres", PGSSLMODE: searchParams.get("sslmode") ?? "disable", ...(searchParams.has("sslmode") ? { PGSSLROOTCERT: searchParams.get("sslrootcert") ?? "system" } : {}),
      PGOPTIONS: "-c default_transaction_read_only=on",
    },
  });
}

/** How many rows each table has, and a checksum of everything in them. */
async function readContents(client: pg.Client) {
  await client.query("set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres'; set extra_float_digits = 1; set bytea_output = 'hex'");
  const { rows } = await client.query<{ name: string }>("select schemaname || '.' || quote_ident(tablename) as name from pg_tables where schemaname in ('public', 'private') order by 1");
  const contents: Contents = {};
  for (const { name } of rows) {
    const { rows: [found] } = await client.query(`select count(*)::int as rows, coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text) collate "C")), '') as checksum from ${name} t`);
    contents[name] = found;
  }
  return contents;
}

/** Everything that decides who can do what, by name, so a difference can be named. Function bodies are compared without spacing. */
async function fingerprint(client: pg.Client) {
  // The two sides find extensions differently, which would show in the text of the rules.
  await client.query("set search_path = public, extensions");
  const { rows } = await client.query<{ item: string; text: string }>(`
    select 'column ' || table_schema || '.' || table_name || '.' || column_name as item, concat_ws(' ', data_type, udt_name, is_nullable, column_default) as text
      from information_schema.columns where table_schema in ('public', 'private')
    union all select 'row security ' || relname, relrowsecurity::text || relforcerowsecurity::text from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
    union all select 'kind ' || t.typname, string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_type t join pg_enum e on e.enumtypid = t.oid
      where t.typnamespace = 'public'::regnamespace group by t.typname
    union all select 'index ' || indexname, indexdef from pg_indexes where schemaname in ('public', 'private')
    union all select 'policy ' || tablename || ': ' || policyname, concat_ws(' ', cmd, roles, permissive, qual, with_check) from pg_policies where schemaname = 'public'
    union all select 'function ' || oid::regprocedure, regexp_replace(prosrc, '\\s+', ' ', 'g') || prosecdef::text from pg_proc
      where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prokind = 'f'
    union all select 'trigger ' || tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid) || tgenabled::text from pg_trigger
      where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
    union all select 'constraint ' || conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'
    union all select 'grant ' || c.relname || ' ' || r || ' ' || p, 'yes' from pg_class c, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege(r, c.oid, p)
    union all select 'run ' || oid::regprocedure || ' ' || r, 'yes' from pg_proc, unnest(array['anon', 'authenticated', 'service_role']) r
      where pronamespace = 'public'::regnamespace and has_function_privilege(r, oid, 'execute')`);
  return new Map(rows.map(({ item, text }) => [item, text]));
}

/** Postgres drops spare brackets when a schema is loaded again, so these two are the same rule written differently. */
const withoutBrackets = (text?: string) => text?.replace(/[()]/g, "");

// What the move changes on purpose, in db/migrations/0003.
const changed = /^(policy .*: the server (records|keeps) |function (private\.(create_profile_for|has_verified_google|erase_person|on_auth_identity_change|forget_google_tokens)|send_feedback|reserve_upload|readable_files|confirm_upload)\(|run (reserve_upload|readable_files|confirm_upload)\(|constraint profiles\.profiles_id_fkey$)/;

async function check() {
  const [theirs, ours] = [await open(supabaseUrl(), true), await open(OWNER_URL, true)];
  const [live, repository] = [await fingerprint(theirs), await fingerprint(ours)];
  const { rows: applied } = await theirs.query("select version, name from supabase_migrations.schema_migrations order by version").catch(() => ({ rows: [] }));
  const { rows: [{ v }] } = await theirs.query("select current_setting('server_version') as v");
  await Promise.all([theirs.end(), ours.end()]);
  const different = [...new Set([...live.keys(), ...repository.keys()])].filter((item) => live.get(item) !== repository.get(item) && !changed.test(item)).sort();
  console.log(`Supabase: Postgres ${v}, ${applied.length} migrations applied, the last ${applied.at(-1)?.version ?? "unknown"}. ${live.size} things compared.`);
  const brackets = different.filter((item) => live.has(item) && repository.has(item) && withoutBrackets(live.get(item)) === withoutBrackets(repository.get(item)));
  for (const item of brackets) console.log(`  only brackets differ, worth a look: ${item}`);
  const real = different.filter((item) => !brackets.includes(item));
  for (const item of real) console.log(`  ${!live.has(item) ? "only in the repository" : !repository.has(item) ? "only on Supabase" : "different"}: ${item}`);
  console.log(real.length ? `${real.length} differences. Settle these before moving any data.` : "The live schema is the one in this repository.");
  if (real.length) process.exitCode = 1;
}

async function backup() {
  const url = supabaseUrl();
  const folder = join(backups, new Date().toISOString().replace(/\.\d+Z$/, "").replaceAll(":", "-"));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const client = await open(url, true);
  // One moment in time for the counts, the people and the rows, whatever anyone does meanwhile.
  await client.query("begin isolation level repeatable read read only");
  const { rows: [{ snapshot }] } = await client.query("select pg_export_snapshot() as snapshot");
  dump(url, "--format=custom", `--snapshot=${snapshot}`, "--schema=public", "--schema=private", "--schema=auth", "--schema=storage", "--schema=supabase_migrations", `--file=${join(folder, "full.dump")}`);
  dump(url, "--data-only", `--snapshot=${snapshot}`, "--schema=public", "--schema=private", "--no-owner", "--no-privileges", `--file=${join(folder, "rows.sql")}`);
  const contents = await readContents(client);
  const { rows: people } = await client.query(`
    select u.id, u.email, u.email_confirmed_at is not null as confirmed, coalesce(u.encrypted_password, '') <> '' as has_password, u.created_at,
      p.email as profile_email, p.full_name as profile_name,
      (select jsonb_agg(jsonb_build_object('provider', i.provider, 'provider_id', i.provider_id, 'data', i.identity_data, 'created_at', i.created_at)) from auth.identities i where i.user_id = u.id) as identities
    from auth.users u left join public.profiles p on p.id = u.id order by u.created_at`);
  const { rows: [{ files }] } = await client.query("select count(*)::int as files from storage.objects");
  await client.query("commit");
  await client.end();
  writeFileSync(join(folder, "people.json"), JSON.stringify(people));
  // Who becomes whom: the ids stay the same, so this is for checking by eye.
  const cell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const mapping = people.map(({ id, email, created_at, identities }) => [id, id, email, identities?.map((i: Identity) => `${i.provider}:${i.provider_id}`).join(" "), new Date(created_at).toISOString()]);
  writeFileSync(join(folder, "people.csv"), [["supabase_id", "neon_id", "email", "sign_in_account", "created_at"], ...mapping].map((row) => row.map(cell).join(",")).join("\n") + "\n");
  writeFileSync(join(folder, "contents.json"), JSON.stringify(contents, null, 2));
  for (const name of readdirSync(folder)) chmodSync(join(folder, name), 0o600);
  const total = Object.values(contents).reduce((sum, { rows }) => sum + rows, 0);
  console.log(`Saved in ${folder}\n  full.dump: ${statSync(join(folder, "full.dump")).size} bytes\n  ${Object.keys(contents).length} tables, ${total} rows, ${people.length} people, ${files} stored files`);
  if (files) console.log("  There are stored files. They are not copied by this script: move them before going live.");
}

type Identity = { provider: string; provider_id: string; data: Record<string, unknown>; created_at: string };
type PersonRow = { id: string; email: string | null; confirmed: boolean; has_password: boolean; created_at: string; profile_email: string | null; profile_name: string | null; identities: Identity[] | null };

function newestBackup() {
  // One that stopped halfway has no contents.json, which is written last.
  const latest = readdirSync(backups).sort().findLast((name) => existsSync(join(backups, name, "contents.json")));
  if (!latest) throw new Error("There is no complete backup yet");
  return join(backups, latest);
}

async function late() {
  const before = JSON.parse(readFileSync(join(newestBackup(), "contents.json"), "utf8")) as Contents;
  const client = await open(supabaseUrl(), true);
  const now = await readContents(client);
  await client.end();
  const changed = Object.keys(now).filter((name) => now[name].checksum !== before[name]?.checksum);
  for (const name of changed) console.log(`  changed since the backup: ${name}, ${before[name]?.rows ?? 0} -> ${now[name].rows} rows`);
  console.log(changed.length ? "These changes are not on Neon." : "Nothing on Supabase has changed since the backup.");
  if (changed.length) process.exitCode = 1;
}

async function restore() {
  if (!branch) throw new Error("Name the Neon branch");
  if (branch === "production" && !flags.includes("--production")) throw new Error("This is the live database. Add --production if you mean it.");
  const folder = newestBackup();
  const read = (name: string) => readFileSync(join(folder, name), "utf8");
  if (process.env.RESTORE_TEST_URL && branch === "production") throw new Error("RESTORE_TEST_URL is for rehearsals only");
  const url = process.env.RESTORE_TEST_URL ?? execFileSync("npx", ["-y", "neon@latest", "connection-string", branch, "--database-name", "neondb"], { encoding: "utf8" }).trim().replace("sslmode=require", "sslmode=verify-full");
  const client = await open(url, false);
  try {
    await client.query("begin");
    const { rows: [{ people: already, sessions }] } = await client.query('select (select count(*)::int from public.profiles) + (select count(*)::int from login."user") as people, (select count(*)::int from login.session) as sessions');
    const replace = flags.includes("--replace");
    if (already && !replace) throw new Error("This branch already has people in it. Add --replace to empty it first.");
    if (sessions && branch === "production") throw new Error("Someone has already signed in on the live copy, so it may hold new work. Nothing was changed.");
    const putBack = await pauseRules(client);
    if (replace) {
      const { rows } = await client.query<{ name: string }>("select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname in ('public', 'private', 'login')");
      await client.query(`truncate ${rows.map(({ name }) => name).join(", ")}`);
    }
    const people = JSON.parse(read("people.json")) as PersonRow[];
    let google = 0;
    for (const person of people) {
      const mine = (person.identities ?? []).filter(({ provider }) => provider === "google");
      const verified = person.confirmed && mine.some(({ data }) => String(data.email_verified) === "true" && String(data.email).toLowerCase() === person.email?.toLowerCase());
      const email = (person.email ?? person.profile_email ?? `${person.id}@erased.invalid`).toLowerCase();
      await client.query(`insert into login."user" (id, name, email, "emailVerified", image, "createdAt") values ($1, $2, $3, $4, $5, $6)`, [
        person.id, person.profile_name ?? String(mine[0]?.data.full_name ?? email), email, verified, mine[0]?.data.avatar_url ?? null, person.created_at,
      ]);
      for (const { provider_id, created_at } of mine) {
        await client.query(`insert into login.account ("accountId", "providerId", "userId", password, "createdAt") values ($1, 'google', $2, $3, $4)`, [provider_id, person.id, person.has_password ? "unusable" : null, created_at]);
        google += 1;
      }
    }
    await load(client, read("rows.sql"));
    await putBack();

    const before = JSON.parse(read("contents.json")) as Contents;
    const after = await readContents(client);
    const wrong = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name]?.rows !== after[name]?.rows || before[name]?.checksum !== after[name]?.checksum);
    for (const name of Object.keys(before)) console.log(`  ${wrong.includes(name) ? "WRONG" : "ok   "} ${name}: ${before[name].rows} -> ${after[name]?.rows ?? "missing"}`);
    if (wrong.length) throw new Error(`Different contents: ${wrong.join(", ")}`);
    const { rows: [{ lost }] } = await client.query(`select count(*)::int as lost from public.profiles p where p.role not in ('rejected', 'revoked') and p.email not like '%@erased.invalid' and not private.has_verified_google(p.id, p.email)`);
    await client.query("commit");
    console.log(`Every table matches. ${people.length} people kept their ids, with ${google} Google accounts.`);
    if (lost) console.log(`  ${lost} people have a profile, but no verified Google account with the same address. Look at them before going live.`);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

/** Runs pg_dump's plain output: statements, and COPY blocks as inserts of text that Postgres reads the same way. */
async function load(client: pg.Client, text: string) {
  const lines = text.split("\n");
  for (let at = 0; at < lines.length; at += 1) {
    const copy = /^COPY (\S+) \((.*)\) FROM stdin;$/.exec(lines[at]);
    if (copy) {
      const [, table, columns] = copy;
      const { rows: types } = await client.query<{ name: string; type: string; generated: boolean }>(
        "select quote_ident(attname) as name, format_type(atttypid, atttypmod) as type, attgenerated <> '' as generated from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped", [table]);
      const typeOf = new Map(types.map(({ name, type }) => [name, type]));
      const names = columns.split(", ");
      const missing = names.filter((name) => !typeOf.has(name));
      if (missing.length) throw new Error(`${table} has no column ${missing.join(", ")}`);
      const values = names.map((name, index) => `$${index + 1}::text::${typeOf.get(name)}`).join(", ");
      for (at += 1; lines[at] !== "\\."; at += 1) await client.query(`insert into ${table} (${columns}) overriding system value values (${values})`, lines[at].split("\t").map(unescape));
    } else if (/^SELECT pg_catalog\.setval\(/.test(lines[at])) await client.query(lines[at]);
    else if (lines[at] && !/^(--|SET |SELECT pg_catalog\.set_config|\\(un)?restrict )/.test(lines[at])) throw new Error(`Unexpected line ${at + 1} in the dump`);
  }
}

const escapes: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
const unescape = (field: string) => (field === "\\N" ? null : field.replace(/\\(.)/g, (_, c: string) => escapes[c] ?? c));

/**
 * Pauses triggers, so that nothing is changed, logged or emailed again, and lifts the links between tables, because
 * some go in circles. Putting a link back makes Postgres check every row. All in the same transaction.
 */
async function pauseRules(client: pg.Client) {
  const { rows: tables } = await client.query<{ name: string }>("select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname in ('public', 'private', 'login')");
  const { rows: links } = await client.query<{ child: string; name: string; definition: string }>(`
    select conrelid::regclass::text as child, quote_ident(conname) as name, pg_get_constraintdef(oid) as definition from pg_constraint
    where contype = 'f' and connamespace in ('public'::regnamespace, 'private'::regnamespace, 'login'::regnamespace)`);
  await client.query(tables.map(({ name }) => `alter table ${name} disable trigger user;`).join("\n"));
  await client.query(links.map(({ child, name }) => `alter table ${child} drop constraint ${name};`).join("\n"));
  return async () => {
    for (const { child, name, definition } of links) await client.query(`alter table ${child} add constraint ${name} ${definition}`);
    await client.query(tables.map(({ name }) => `alter table ${name} enable trigger user;`).join("\n"));
  };
}

const commands: Record<string, () => Promise<void>> = { check, backup, restore, late };
if (!commands[command]) throw new Error("Use check, backup, restore or late");
await commands[command]();
