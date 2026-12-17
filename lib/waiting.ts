import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/auth";

/** How many people are waiting for an answer this admin can give. */
export async function countWaiting(role: Role) {
  if (role === "employee") return 0;
  const supabase = await createClient();
  const [requests, pending] = await Promise.all([
    supabase.from("employee_requests").select("*", { count: "exact", head: true }).eq("status", "open"),
    role === "super_admin" ? supabase.from("profiles").select("id, employee_requests(status)").eq("role", "pending") : null,
  ]);
  // The menu is on every page, so a failed count must not take the page down with it.
  if (requests.error || pending?.error) return 0;
  // Someone asking to be added as an employee is already in the first count.
  const admins = (pending?.data ?? []).filter(({ employee_requests }) => employee_requests?.status !== "open");
  return (requests.count ?? 0) + admins.length;
}
