"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { addRepository, removeRepository } from "./actions";

export function AddRepository({ projectId }: { projectId: string }) {
  const [state, action] = useActionState(addRepository.bind(null, projectId), {});
  return (
    <form action={action} className="space-y-3">
      <Field help="The repository as owner/name, so its pull requests and reviews count for this project."
        name="repository"
        label="Add a repository" placeholder="example-org/website"
        hint="As owner/name, such as NaskenAI/attendance, or paste its address."
        defaultValue={state.values?.repository}
        error={state.errors?.repository?.[0]}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
      />
      <SubmitButton variant="outline" pendingLabel="Adding…">
        Add repository
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveRepository({ projectId, id, name }: { projectId: string; id: string; name: string }) {
  return (
    <form action={removeRepository.bind(null, projectId, id)}>
      <SubmitButton variant="outline" aria-label={`Remove ${name}`} pendingLabel="Removing…">
        Remove
      </SubmitButton>
    </form>
  );
}
