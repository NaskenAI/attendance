"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import type { ButtonStyle } from "@/components/ui/button";
import { changeStatus } from "../actions";

type Props = { id: string; change: Parameters<typeof changeStatus>[1]; label: string } & Pick<ButtonStyle, "variant">;

export function StatusButton({ id, change, label, variant = "outline" }: Props) {
  const [state, action] = useActionState(changeStatus.bind(null, id, change), {});
  return (
    <form action={action}>
      <SubmitButton variant={variant} pendingLabel="Saving…">
        {label}
      </SubmitButton>
      <FormMessage state={{ message: state.error }} />
    </form>
  );
}
