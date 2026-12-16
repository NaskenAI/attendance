// Adds a demo class with made-up students to the LOCAL database.
// It never reads a database address from the environment or a file, so it
// cannot be pointed at a hosted project.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const DEMO_CLASS_ID = "00000000-0000-4000-8000-000000000001";

const names = [
  "Aarav Example", "Bhavna Example", "Chetan Example", "Divya Example", "Eshan Example",
  "Farah Example", "Gautam Example", "Harini Example", "Ishaan Example", "Jaya Example",
  "Karthik Example", "Lakshmi Example", "Manav Example", "Nandini Example", "Omkar Example",
  "Pooja Example", "Qasim Example", "Ritu Example", "Sanjay Example", "Tara Example",
  "Uday Example", "Vidya Example", "Waseem Example", "Xavier Example", "Yamini Example",
  "Zoya Example", "Anil Example", "Bina Example", "Charan Example", "Deepa Example",
];

/** Throws unless this is a development machine and its own local database. */
export function assertLocalDevelopment(databaseUrl: string, env: Record<string, string | undefined>) {
  if (env.NODE_ENV === "production" || env.VERCEL || env.VERCEL_ENV) {
    throw new Error("The seed script is for local development only and does not run in production.");
  }
  if (!["127.0.0.1", "localhost"].includes(new URL(databaseUrl).hostname)) {
    throw new Error("The seed script only writes to the local database.");
  }
}

export async function seed(client: Pick<pg.Client, "query">) {
  const { rowCount } = await client.query(
    `insert into public.classes (id, name, description, timezone)
     values ($1, 'Demo class', 'Made-up students for local development', 'Asia/Kolkata')
     on conflict do nothing`,
    [DEMO_CLASS_ID],
  );
  if (rowCount === 0) return 0;
  const students = await client.query(
    `insert into public.students (class_id, full_name, roll_number)
     select $1, name, 'D' || lpad(position::text, 2, '0')
     from unnest($2::text[]) with ordinality as list (name, position)`,
    [DEMO_CLASS_ID, names],
  );
  return students.rowCount ?? 0;
}

async function main() {
  let databaseUrl: string;
  try {
    const status = execFileSync("npx", ["supabase", "status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    databaseUrl = JSON.parse(status).DB_URL;
  } catch {
    throw new Error("The local database is not running. Start it with: npm run db:start");
  }
  assertLocalDevelopment(databaseUrl, process.env);

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("begin");
    const added = await seed(client);
    await client.query("commit");
    console.log(added ? `Added "Demo class" with ${added} made-up students.` : "The demo class is already there.");
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
