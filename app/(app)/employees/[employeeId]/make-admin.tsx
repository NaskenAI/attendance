"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { makeAdmin } from "../actions";

export function MakeAdmin({ id, name, project }: { id: string; name: string; project: string }) {
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Make admin</Button>}
      title={`Make ${name} an admin?`}
      description={`They lose My attendance, My reports and Reviews straight away, and their place on ${project}, including any tech lead level. Their employee record is archived, so their attendance and reports are kept. As an admin they see no projects until you give them some under Admins > Project access.`}
      confirmLabel="Make admin"
      pendingLabel="Saving…"
      done={`${name} is now an admin`}
      action={() => makeAdmin(id)}
    />
  );
}
