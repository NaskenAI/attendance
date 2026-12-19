import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { keepQuery } from "@/lib/moved";

/** Catch-up is now the "Since you last looked" part of Home. Chosen days come along. */
export default async function CatchUpPage({ searchParams }: PageProps<"/catch-up">) {
  await requireMember();
  redirect(`/${keepQuery(await searchParams, ["from", "to"])}#since`);
}
