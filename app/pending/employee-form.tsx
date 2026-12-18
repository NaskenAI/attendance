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
      <Field help="Your full name, as your manager knows you."
        name="full_name"
        label="Full name" placeholder="Priya Sharma"
        required
        maxLength={120}
        autoComplete="name"
        defaultValue={values?.full_name}
        error={errors?.full_name?.[0]}
      />
      <Field help="Optional. Your company's ID for you, if it uses one."
        name="employee_id"
        label="Employee ID (optional)" placeholder="1024"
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
      <FormMessage state={state} />
    </form>
  );
}
