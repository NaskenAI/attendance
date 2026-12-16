import { ButtonLink } from "@/components/button-link";
import { requireAdmin } from "@/lib/auth";

export default async function HomePage() {
  const profile = await requireAdmin();
  return (
    <>
      <h1 className="text-2xl font-bold">Welcome{profile.full_name ? `, ${profile.full_name}` : ""}</h1>
      <p className="text-muted">
        You have {profile.role === "super_admin" ? "super admin" : "admin"} access. Taking attendance comes in
        the next update. For now you can set up classes and students.
      </p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/students">Students</ButtonLink>
        <ButtonLink href="/classes">Classes</ButtonLink>
      </div>
    </>
  );
}
