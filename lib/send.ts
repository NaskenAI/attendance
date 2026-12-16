/** Thrown when the server answers with an error. Other errors mean no answer. */
export class ReplyError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`Request failed: ${status}`);
  }
}

/** Sends JSON from the browser, or reads it when there is no body. */
export async function send<Reply>(url: string, body?: object): Promise<Reply> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    // A signed-out visitor is redirected to the sign-in page. Treat that as a failure.
    redirect: "error",
    cache: "no-store",
    // Lets a save finish if the page is closed straight afterwards.
    keepalive: Boolean(body),
    signal: AbortSignal.timeout(15_000),
  });
  const reply = await response.json();
  if (!response.ok) throw new ReplyError(response.status, reply);
  return reply;
}
