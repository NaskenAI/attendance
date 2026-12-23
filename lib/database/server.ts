import "server-only";
import { getSession } from "@/lib/sign-in";
import { connect } from "./api";

/** A client that acts as the signed-in user, so Row Level Security applies. */
export async function createClient() {
  const session = await getSession();
  return connect(session && { role: "authenticated", sub: session.userId, session_id: session.id });
}
