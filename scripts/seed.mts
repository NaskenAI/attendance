// Adds a demo project with made-up employees to the LOCAL database.
// It never reads a database address from the environment or a file, so it
// cannot be pointed at a hosted project.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const DEMO_PROJECT_ID = "00000000-0000-4000-8000-000000000001";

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
    `insert into public.projects (id, name, description, timezone, start_date)
     values ($1, 'Demo project', 'Made-up employees for local development', 'Asia/Kolkata', current_date - 60)
     on conflict do nothing`,
    [DEMO_PROJECT_ID],
  );
  if (rowCount === 0) return 0;
  const employees = await client.query(
    `insert into public.employees (project_id, full_name, employee_id, created_at)
     select $1, name, 'DEMO-' || lpad(position::text, 2, '0'), now() - interval '60 days'
     from unnest($2::text[]) with ordinality as list (name, position)`,
    [DEMO_PROJECT_ID, names],
  );
  await client.query(
    `insert into public.project_schedules (project_id, effective_from, weekdays, start_time)
     values ($1, current_date - 56, '{1,2,3,4,5}', '09:30')`,
    [DEMO_PROJECT_ID],
  );
  // Eight weeks of meetings, with one in nine left unrecorded and one in eleven cancelled.
  await client.query(
    `insert into public.meetings (project_id, meeting_date, start_time, name, status, cancel_reason)
     select $1, day, start_time, private.meeting_name(day, start_time),
       case when position % 11 = 4 then 'cancelled' else 'held' end::public.meeting_status,
       case when position % 11 = 4 then 'Holiday' end
     from (select *, row_number() over (order by day) as position
           from private.scheduled_dates($1, null, current_date - 1)) as due
     where position % 9 <> 5`,
    [DEMO_PROJECT_ID],
  );
  await client.query(
    `insert into public.attendance (meeting_id, employee_id)
     select m.id, e.id
     from (select id, row_number() over (order by meeting_date) as position
           from public.meetings where project_id = $1 and status = 'held') as m
     cross join (select id, row_number() over (order by employee_id) as position
                 from public.employees where project_id = $1) as e
     where (e.position * 7 + m.position * 5) % 13 >= 2 + e.position % 5`,
    [DEMO_PROJECT_ID],
  );
  return employees.rowCount ?? 0;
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
    console.log(added ? `Added "Demo project" with ${added} made-up employees and eight weeks of attendance.` : "The demo project is already there.");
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
