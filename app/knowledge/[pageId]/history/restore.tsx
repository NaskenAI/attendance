"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";
import { restoreVersion } from "../../actions";

export function RestoreVersion({ id, number }: { id: string; number: number }) {
  const [kind, setKind] = useState<"small_fix" | "rules_changed">("small_fix");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-64">
        <SelectField hint="If you choose Changed the rules, everyone who confirmed this page has to read it and confirm again." help="Small fix keeps who has read it; Changed the rules asks everyone to read it again."
          id={`restore-${number}`}
          label="Kind of change"
          options={[
            { value: "small_fix", label: "Small fix" },
            { value: "rules_changed", label: "Changed the rules" },
          ]}
          value={kind}
          onValueChange={(value) => setKind(value as typeof kind)}
        />
      </div>
      <ConfirmDialog
        trigger={<Button variant="outline">Restore version {number}</Button>}
        title={`Restore version ${number}?`}
        description={
          kind === "rules_changed"
            ? "Its text becomes a new version, and everyone who must read the page confirms again."
            : "Its text becomes a new version. Nothing is deleted, and confirmations stay."
        }
        confirmLabel="Restore"
        pendingLabel="Restoring…"
        action={async () => {
          const result = await restoreVersion(id, number, kind);
          return result?.message ? { error: result.message } : undefined;
        }}
      />
    </div>
  );
}
