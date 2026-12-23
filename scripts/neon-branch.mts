// Prepares an empty Neon branch for the app: buckets, the key the app signs with, the Data API, tables and rules, and
// the sign-in role. Writes what the app needs to .env.neon-<branch>, which is never committed, and prints no secrets.
// Usage: node scripts/neon-branch.mts <branch> [--production]
//        node scripts/neon-branch.mts <test branch> --remove    deletes the branch, its data, its key and its settings file
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { migrate, setLoginRole } from "./database.mts";

const [branch, flag] = process.argv.slice(2);
if (!branch) throw new Error("Name the Neon branch");
if (branch === "production" && flag !== "--production") throw new Error("This is the live database. Add --production if you mean it.");
const output = `.env.neon-${branch}`;
if (branch === "production" && process.argv.includes("--remove")) throw new Error("This script never deletes the live branch");
if (existsSync(output) && flag !== "--remove") throw new Error(`${output} is already there, so this branch was set up before. Its keys would stop working.`);

const neon = (...args: string[]) => execFileSync("npx", ["-y", "neon@latest", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const step = (text: string) => console.log(`- ${text}`);
const { projectId } = JSON.parse(execFileSync("cat", [".neon"], { encoding: "utf8" })) as { projectId: string };
const branches = JSON.parse(neon("branches", "list", "-o", "json")) as { id: string; name: string }[];
const id = branches.find(({ name }) => name === branch)?.id;
if (!id) throw new Error(`There is no Neon branch called ${branch}`);

if (flag === "--remove") {
  const { jwks: keys } = JSON.parse(neon("api", `/projects/${projectId}/jwks`)) as { jwks: { id: string; jwks_url: string }[] };
  neon("branches", "delete", id);
  // Deleting a branch leaves its key registered, and that key would open the live data.
  for (const key of keys.filter(({ jwks_url }) => jwks_url.includes(id))) neon("api", `/projects/${projectId}/jwks/${key.id}`, "--method", "DELETE");
  rmSync(output, { force: true });
  console.log(`Removed ${branch}, its key and ${output}.`);
  process.exit();
}

// Neon accepts any key registered in a project on every branch of it, so a test branch's key would open the live data.
const { jwks } = JSON.parse(neon("api", `/projects/${projectId}/jwks`)) as { jwks: { id: string; jwks_url: string }[] };
if (branch === "production" && jwks.length > 0) {
  throw new Error(`Remove the test branches and their keys first. Still registered: ${jwks.map((key) => `${key.id} (${key.jwks_url})`).join(", ")}`);
}
const live = branches.find(({ name }) => name === "production")?.id;
if (branch !== "production" && live && jwks.some(({ jwks_url }) => jwks_url.includes(live))) {
  throw new Error("The live branch is in use, and this branch's key would open it. Make a separate Neon project for tests.");
}

const connection = (...args: string[]) => neon("connection-string", branch, "--database-name", "neondb", ...args).trim();
const client = new pg.Client({ connectionString: connection().replace("sslmode=require", "sslmode=verify-full") });
await client.connect();
const { rowCount: used } = await client.query("select 1 from pg_namespace where nspname in ('private', 'login')");
if (used) throw new Error("This branch already has the app's tables");

step("Buckets for private images, and a public one for the public half of the signing key");
const buckets = neon("buckets", "list", "--branch", branch, "-o", "json");
for (const [name, access] of [["feedback", "private"], ["knowledge", "private"], ["public-keys", "public_read"]]) {
  if (!buckets.includes(`"${name}"`)) neon("buckets", "create", name, "--access-level", access, "--branch", branch);
}
const storage = JSON.parse(neon("api", `/projects/${projectId}/branches/${id}/storage`)) as { s3_endpoint: string; region: string };

step("The key the app signs its requests with");
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const kid = randomBytes(8).toString("hex");
const folder = mkdtempSync(join(tmpdir(), "attendance-key-"));
try {
  const file = join(folder, "data-api.json");
  writeFileSync(file, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" }] }));
  neon("buckets", "object", "put", `public-keys/data-api.json`, "--file", file, "--content-type", "application/json", "--branch", branch);
} finally {
  rmSync(folder, { recursive: true });
}
const jwksUrl = `${storage.s3_endpoint}/public-keys/data-api.json`;
if (!(await fetch(jwksUrl)).ok) throw new Error("The public key can't be read back from its bucket");

step("The Data API");
const api = JSON.parse(neon("data-api", "create", "--branch", branch, "--database", "neondb", "--auth-provider", "external", "--provider-name", "attendance", "--jwks-url", jwksUrl, "--jwt-audience", "attendance-data-api", "--skip-auth-schema", "--db-schemas", "public", "--db-max-rows", "1000", "-o", "json")) as { url: string };

step("Tables, functions and access rules");
await migrate(client);
const password = await setLoginRole(client);
await client.end();
neon("data-api", "refresh-schema", "--branch", branch, "--database", "neondb");

step("A key for the private buckets");
const files = JSON.parse(neon("credentials", "create", "--branch", branch, "--name", "attendance-app", "--scope", "storage:read", "--scope", "storage:write", "-o", "json")) as { token_id: string; s3_secret_access_key: string };

const login = new URL(connection("--pooled"));
login.username = "attendance_login";
login.password = password;
login.searchParams.set("sslmode", "verify-full");
const settings = {
  DATA_API_URL: api.url,
  DATA_API_KEY_ID: kid,
  DATA_API_SIGNING_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString().trim().replaceAll("\n", "\\n"),
  LOGIN_DATABASE_URL: login.toString(),
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  AWS_ENDPOINT_URL_S3: storage.s3_endpoint,
  AWS_REGION: storage.region,
  AWS_ACCESS_KEY_ID: files.token_id,
  AWS_SECRET_ACCESS_KEY: files.s3_secret_access_key,
  PRODUCTION_NEON_ENDPOINT: branch === "production" ? new URL(api.url).hostname.split(".")[0] : "",
};
writeFileSync(output, Object.entries(settings).filter(([, value]) => value).map(([name, value]) => `${name}="${value}"\n`).join(""), { mode: 0o600 });
console.log(`Ready. The app's settings are in ${output}.`);
