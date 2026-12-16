"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { ProjectSelect } from "@/components/project-select";
import { approveRequest, rejectRequest, type ApproveState, type RejectState } from "./actions";

type Props = { id: string; projects: { id: string; name: string }[]; initial: ApproveState["values"] };

export function ApproveForm({ id, projects, initial }: Props) {
  const [state, action] = useActionState<ApproveState, FormData>(approveRequest.bind(null, id), { values: initial });
  const { values, errors } = state;
  const shared = (name: "full_name" | "employee_id" | "start_date") => ({
    name,
    id: `${id}-${name}`,
    defaultValue: values?.[name],
    error: errors?.[name]?.[0],
    autoComplete: "off",
  });
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field {...shared("full_name")} label="Full name" required maxLength={120} />
      <Field {...shared("employee_id")} label="Employee ID (optional)" maxLength={40} />
      <ProjectSelect
        id={`${id}-project`}
        projects={projects}
        defaultValue={values?.project_id}
        error={errors?.project_id?.[0]}
      />
      <Field
        {...shared("start_date")}
        label="Start date"
        hint="Blank means today. Meetings before this date never count as missed."
        type="date"
      />
      <SubmitButton pendingLabel="Approving…" aria-label={`Approve ${initial?.full_name}`}>
        Approve
      </SubmitButton>
      <FormMessage message={state.message} />
    </form>
  );
}

export function RejectForm({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState<RejectState, FormData>(rejectRequest.bind(null, id), {});
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-accent underline">Reject instead</summary>
      <form action={action} className="space-y-4 pt-2" noValidate>
        <Field
          name="reason"
          id={`${id}-reason`}
          label="Reason (optional)"
          hint="They will see this, and can ask again."
          maxLength={300}
          autoComplete="off"
          defaultValue={state.values?.reason}
          error={state.errors?.reason?.[0]}
        />
        <SubmitButton variant="danger" pendingLabel="Rejecting…" aria-label={`Reject ${name}`}>
          Reject
        </SubmitButton>
        <FormMessage message={state.message} />
      </form>
    </details>
  );
}
