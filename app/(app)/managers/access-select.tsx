"use client";

import { useId, useOptimistic, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { notify, notifyProblem } from "@/components/ui/sonner";
import { accessLevels, type AccessChoice } from "@/lib/access-levels";
import { manageAllProjects, setAccess } from "./actions";

type Props = {
  profileId: string;
  projectId: string;
  level: AccessChoice;
  /** Whose access, and to what. */
  label: string;
  /** The levels on offer: a tech lead's other projects offer only None and View. */
  choices?: AccessChoice[];
};

/** One admin's access to one project. Saves as soon as it is chosen. */
export function AccessSelect({ profileId, projectId, level, label, choices }: Props) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [shown, show] = useOptimistic(level);
  return (
    <Select
      value={shown}
      disabled={pending}
      onValueChange={(chosen) =>
        startTransition(async () => {
          show(chosen as AccessChoice);
          const { error } = await setAccess(profileId, projectId, chosen as AccessChoice);
          if (error) notifyProblem(error);
          else notify("Access saved");
        })
      }
    >
      <SelectTrigger id={id} aria-label={label} className="max-w-36 min-w-28">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(accessLevels)
          .filter(([value]) => !choices || choices.includes(value as AccessChoice))
          .map(([value, name]) => (
          <SelectItem key={value} value={value}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ManageAll({ profileId, name }: { profileId: string; name: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" aria-label={`Edit all current projects: ${name}`}>
          Edit all current projects
        </Button>
      }
      title="Edit all current projects?"
      description={`${name} can change every active project. Projects you create later still need access.`}
      confirmLabel="Give access"
      pendingLabel="Saving…"
      done="Access saved"
      action={() => manageAllProjects(profileId)}
    />
  );
}
