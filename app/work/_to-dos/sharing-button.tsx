"use client";

import { FormDialog } from "@/components/form-dialog";
import type { SharingProps } from "@/components/sharing-fields";
import { SharingForm } from "@/components/sharing-form";
import { Button } from "@/components/ui/button";

/** Who can see the viewer's to-dos, for every to-do without a setting of its own. */
export function ToDoSharingButton(sharing: Omit<SharingProps, "error" | "follows">) {
  return (
    <FormDialog
      trigger={<Button variant="outline">Sharing</Button>}
      title="Who can see my to-dos"
      description="For every to-do that has no setting of its own, also earlier ones. Others can only read them."
    >
      {(close) => <SharingForm kind="to_do" {...sharing} onDone={close} />}
    </FormDialog>
  );
}
