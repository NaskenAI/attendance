import { ButtonLink } from "@/components/button-link";

export default function NotFound() {
  return (
    <>
      <h1 className="text-xl font-medium">Not found</h1>
      <p className="text-muted-foreground">It may have been deleted, or the address may be wrong.</p>
      <ButtonLink href="/">Go to the start page</ButtonLink>
    </>
  );
}
