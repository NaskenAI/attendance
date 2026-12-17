import type { Metadata } from "next";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "My reports" };

export default async function MyReportsPage() {
  await requireEmployee();
  return (
    <>
      <h1 className="text-2xl font-bold">My reports</h1>
      <p className="text-muted">There are no weekly reports to write yet.</p>
    </>
  );
}
