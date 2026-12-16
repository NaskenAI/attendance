import { signOut } from "@/app/auth/actions";
import { SubmitButton } from "./button";

export function SignOutButton() {
  return (
    <form action={signOut}>
      <SubmitButton variant="secondary" pendingLabel="Signing out…">
        Sign out
      </SubmitButton>
    </form>
  );
}
