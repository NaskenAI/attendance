"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { ProjectSelect } from "@/components/project-select";
import { Button } from "@/components/ui/button";
import { approveRequest, rejectRequest, type ApproveState, type RejectState } from "./actions";

type ApproveProps = { id: string; projects: { id: string; name: string }[]; initial: ApproveState["values"] };

/** Opens the details to check, and approves from there. */
export function ApproveRequest(props: ApproveProps) {
  const name = props.initial?.full_name;
  return (
    <FormDialog
      trigger={
        <Button variant="outline" aria-label={`Approve ${name}`}>
          Approve
        </Button>
      }
      title={`Approve ${name}`}
      description="Check the details. They are added to the project as an employee."
    >
      {(close) => <ApproveForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function ApproveForm({ id, projects, initial, onDone }: ApproveProps & { onDone: () => void }) {
  const [state, action] = useActionState<ApproveState, FormData>(
    thenDone(approveRequest.bind(null, id), onDone, "Employee approved"),
    { values: initial },
  );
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
      <Field help="Enter the person's full name as you want it on reports and letters." {...shared("full_name")} label="Full name" placeholder="Priya Sharma" required maxLength={120} />
      <Field help="Optional. Your company's ID for this person, if you use one." {...shared("employee_id")} label="Employee ID (optional)" placeholder="1024" maxLength={40} />
      <ProjectSelect
        id={`${id}-project`}
        projects={projects}
        defaultValue={values?.project_id}
        error={errors?.project_id?.[0]}
      />
      <Field help="Meetings before this date never count as missed."
        {...shared("start_date")}
        label="Start date"
        hint="Blank means today. Meetings before this date never count as missed."
        type="date"
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Approving…">Approve employee</SubmitButton>
      </div>
    </form>
  );
}

type RejectProps = { id: string; name: string };

export function RejectRequest(props: RejectProps) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" aria-label={`Reject ${props.name}`}>
          Reject
        </Button>
      }
      title={`Reject ${props.name}?`}
      description="They get no access. They can correct their details and ask again."
    >
      {(close) => <RejectForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function RejectForm({ id, onDone }: RejectProps & { onDone: () => void }) {
  const [state, action] = useActionState<RejectState, FormData>(
    thenDone(rejectRequest.bind(null, id), onDone, "Request rejected"),
    {},
  );
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="The person sees this reason, so they know what to do next."
        name="reason"
        label="Reason (optional)"
        hint="They will see this."
        maxLength={300}
        autoComplete="off"
        defaultValue={state.values?.reason}
        error={state.errors?.reason?.[0]}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton variant="destructive" pendingLabel="Rejecting…">
          Reject request
        </SubmitButton>
      </div>
    </form>
  );
}
