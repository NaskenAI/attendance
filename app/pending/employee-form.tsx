"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { ProjectSelect } from "@/components/project-select";
import { submitEmployeeRequest, type EmployeeRequestState } from "./actions";

type Props = { projects: { id: string; name: string }[]; initial: EmployeeRequestState["values"] };

export function EmployeeRequestForm({ projects, initial }: Props) {
  const [state, action] = useActionState<EmployeeRequestState, FormData>(submitEmployeeRequest, { values: initial });
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field
        name="full_name"
        label="Full name"
        required
        maxLength={120}
        autoComplete="name"
        defaultValue={values?.full_name}
        error={errors?.full_name?.[0]}
      />
      <Field
        name="employee_id"
        label="Employee ID (optional)"
        maxLength={40}
        autoComplete="off"
        defaultValue={values?.employee_id}
        error={errors?.employee_id?.[0]}
      />
      <ProjectSelect
        id="project"
        projects={projects}
        defaultValue={values?.project_id}
        error={errors?.project_id?.[0]}
      />
      <SubmitButton pendingLabel="Sending…">Send request</SubmitButton>
      <FormMessage message={state.message} />
    </form>
  );
}
