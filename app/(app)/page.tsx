import { requireAdmin } from "@/lib/auth";

export default async function HomePage() {
  const profile = await requireAdmin();
  return (
    <>
      <h1 className="text-2xl font-bold">Welcome{profile.full_name ? `, ${profile.full_name}` : ""}</h1>
      <p className="text-muted">
        You have {profile.role === "super_admin" ? "super admin" : "admin"} access. Classes and students come in the
        next update.
      </p>
    </>
  );
}
