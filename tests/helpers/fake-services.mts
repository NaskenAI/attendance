// Stands in for GitHub, Anthropic and Resend in the browser tests. Everything is made up.
import { createServer } from "node:http";

const PERSON = { id: 4242, node_id: "U_4242", login: "octo-example" };
const now = new Date().toISOString();
const oid = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
let failNext = false;
/** What Resend holds about received emails, set by a test. */
const receivedEmails = new Map<string, unknown>();

/** Private files, by path, as Neon's buckets keep them. */
const files = new Map<string, { type: string; body: Buffer }>();

const page = (nodes: unknown[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
const repository = {
  defaultBranchRef: { name: "main" },
  refs: page([
    {
      name: "main",
      target: {
        history: page([
          { oid, message: "Add <b>export</b> button\n\nCo-authored-by: Someone", committedDate: now, additions: 12, deletions: 3, changedFilesIfAvailable: 2 },
        ]),
      },
    },
  ]),
  pullRequests: page([
    {
      number: 7, title: "Export to CSV", state: "MERGED", updatedAt: now, createdAt: now, mergedAt: now, closedAt: now,
      bodyText: "Adds a download.", author: { databaseId: PERSON.id }, files: { nodes: [] }, reviews: { nodes: [] },
    },
  ]),
};

/** The copy for the Reviews pages: two of the person's own, one of them merged by someone else. */
const day = 86_400_000;
// One moment for them all: a millisecond more would turn "1 day" between two of them into 23 hours.
const started = Date.now();
const before = (days: number) => new Date(started - days * day).toISOString();
const me = { login: PERSON.login, databaseId: PERSON.id };
const other = { login: "outside-example", databaseId: 99 };
const synced = (number: number, title: string, values: object) => ({
  number, title, url: `https://github.com/NaskenAI/demo/pull/${number}`, state: "OPEN", isDraft: false, createdAt: before(3), mergedAt: null,
  closedAt: null, updatedAt: before(1), changedFiles: 12, additions: 240, deletions: 80, author: me, mergedBy: null, reviews: { nodes: [] }, ...values,
});
const pullRequests = page([
  synced(8, "Show totals under the table", {}),
  synced(7, "Export to CSV", {
    state: "MERGED", mergedAt: before(1), closedAt: before(1), mergedBy: other,
    reviews: { nodes: [{ fullDatabaseId: "7001", state: "APPROVED", submittedAt: before(2), author: other }] },
  }),
]);

createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  const url = new URL(request.url ?? "/", "http://localhost");
  const send = (status: number, value?: unknown) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(value === undefined ? undefined : JSON.stringify(value));
  };
  const path = url.pathname;

  if (path === "/ready") return send(200, {});
  if (path.startsWith("/feedback/") || path.startsWith("/knowledge/")) {
    response.setHeader("Access-Control-Allow-Origin", "*").setHeader("Access-Control-Allow-Headers", "*").setHeader("Access-Control-Allow-Methods", "*");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    if (!url.searchParams.has("X-Amz-Signature")) return send(403, {});
    if (request.method === "PUT") {
      files.set(path, { type: request.headers["content-type"] ?? "", body: Buffer.concat(chunks) });
      return send(200, {});
    }
    const file = files.get(path);
    if (!file) return send(404, {});
    response.writeHead(200, { "Content-Type": file.type, "Content-Length": file.body.length });
    return response.end(request.method === "HEAD" ? undefined : file.body);
  }
  if (path === "/fail-next") {
    failNext = true;
    return send(200, {});
  }
  if (path === "/reset-pulls") {
    pullRequests.nodes = pullRequests.nodes.slice(-2);
    return send(200, {});
  }
  if (path === "/open-pull") {
    // Someone just opened one on GitHub.
    pullRequests.nodes.unshift(synced(9, "Fix the date in the header", { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }));
    return send(200, {});
  }
  if (path.startsWith("/store-email/")) {
    receivedEmails.set(path.slice("/store-email/".length), JSON.parse(Buffer.concat(chunks).toString()));
    return send(200, {});
  }
  if (path === "/login/oauth/authorize") {
    const back = new URL(url.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "one-time-code");
    back.searchParams.set("state", url.searchParams.get("state")!);
    response.writeHead(302, { Location: back.toString() });
    return response.end();
  }
  if (path === "/login/oauth/access_token") return send(200, { access_token: "made-up" });
  if (path === "/user" || path === `/user/${PERSON.id}`) return send(200, PERSON);
  if (path.startsWith("/applications/")) return send(204);
  if (path.endsWith("/access_tokens")) return send(201, { token: "made-up" });
  if (path === "/repos/NaskenAI/demo/installation") return send(200, { id: 1 });
  if (path === "/repos/NaskenAI/demo" || path === "/repos/elsewhere/public") return send(200, {});
  if (path === "/graphql") {
    if (failNext) {
      failNext = false;
      return send(502, {});
    }
    if (Buffer.concat(chunks).toString().includes("isDraft")) return send(200, { data: { repository: { pullRequests } } });
    await new Promise((done) => setTimeout(done, 1500)); // Long enough to see "Collecting".
    return send(200, { data: { repository } });
  }
  if (path === "/anthropic/v1/messages") {
    const text = JSON.stringify({
      bullets: [
        { text: "Added a button that downloads the report.", ids: [oid.slice(0, 10), "NaskenAI/demo#7"] },
        { text: "Rewrote everything.", ids: ["made-up-id"] },
      ],
    });
    return send(200, {
      id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn",
      stop_sequence: null, content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 },
    });
  }
  if (path === "/emails/batch") {
    const emails = JSON.parse(Buffer.concat(chunks).toString()) as unknown[];
    return send(200, { data: emails.map((_, index) => ({ id: `sent-${index}` })) });
  }
  if (path.startsWith("/emails/receiving/")) return send(200, receivedEmails.get(path.slice("/emails/receiving/".length)) ?? { from: "someone@example.com", text: "A reply" });
  if (path === "/emails") return send(200, { id: "sent" });
  send(404, {});
}).listen(Number(process.argv[2]), "localhost");
