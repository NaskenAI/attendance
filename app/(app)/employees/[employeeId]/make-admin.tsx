"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { makeAdmin } from "../actions";

export function MakeAdmin({ id, name, project }: { id: string; name: string; project: string }) {
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Make manager</Button>}
      title={`Make ${name} a manager?`}
      description={`They lose their project page, with its Reviews and Weekly reports, straight away, and their place on ${project}, including any tech lead level. Their employee record is archived, so their attendance and reports are kept. As a manager they see no projects until you give them some under Managers > Project access.`}
      confirmLabel="Make manager"
      pendingLabel="Saving…"
      done={`${name} is now a manager`}
      action={() => makeAdmin(id)}
    />
  );
}
