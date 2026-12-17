"use client";

import { useActionState } from "react";
import { saveSharing } from "@/app/sharing/actions";
import { SubmitButton } from "@/components/button";
import { FormMessage } from "@/components/field";
import { thenDone } from "@/components/form-dialog";
import { SharingFields, type SharingProps } from "@/components/sharing-fields";
import type { SharedKind } from "@/lib/sharing";

type Props = Omit<SharingProps, "error" | "follows"> & { kind: SharedKind; /** Closes the dialog it is in. */ onDone?: () => void };

/** The viewer's usual setting for one kind of item. */
export function SharingForm({ kind, onDone, ...fields }: Props) {
  const save = saveSharing.bind(null, kind);
  const [state, action] = useActionState(onDone ? thenDone(save, onDone) : save, {});
  return (
    <form action={action} className="space-y-4">
      <SharingFields {...fields} error={state.errors?.people?.[0]} />
      <SubmitButton variant="outline" pendingLabel="Saving…">
        Save sharing
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
