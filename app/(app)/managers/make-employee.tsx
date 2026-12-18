"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage, SelectField } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { ProjectSelect } from "@/components/project-select";
import { Button } from "@/components/ui/button";
import { accessLevels } from "@/lib/access-levels";
import { makeEmployee, type MakeEmployeeState } from "./actions";

type Props = {
  id: string;
  name: string | null;
  email: string;
  projects: { id: string; name: string }[];
  /** What they lose, such as "Edit on Demo". */
  access: string[];
  /** Projects where they have an employee record from before. */
  before: string[];
};

const list = new Intl.ListFormat("en-GB");

/** Asks for the employee's details, and says what the admin loses. */
export function MakeEmployee(props: Props) {
  const { email, access, before } = props;
  return (
    <FormDialog
      trigger={
        <Button variant="outline" aria-label={`Make employee ${email}`}>
          Make employee
        </Button>
      }
      title={`Make ${props.name ?? email} an employee?`}
      description={[
        `${email} stops being a manager straight away.`,
        access.length > 0 ? `They lose ${list.format(access)}.` : "They have no project access to lose.",
        "They keep signing in with Google, and see only their own attendance, reports and reviews.",
        before.length > 0 &&
          `They were on ${list.format(before)} before. Choosing that project brings their record back with its attendance and reports, and details left blank stay as they were.`,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {(close) => <MakeEmployeeForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function MakeEmployeeForm({ id, name, email, projects, onDone }: Props & { onDone: () => void }) {
  const [state, action] = useActionState<MakeEmployeeState, FormData>(
    thenDone(makeEmployee.bind(null, id), onDone, `${name ?? email} is now an employee`),
    { values: { full_name: name ?? "" } },
  );
  const { values, errors } = state;
  const shared = (field: "full_name" | "employee_id" | "start_date") => ({
    name: field,
    id: `${id}-${field}`,
    defaultValue: values?.[field],
    error: errors?.[field]?.[0],
    autoComplete: "off",
  });
  return (
    <form action={action} className="space-y-4" noValidate>
      <ProjectSelect id={`${id}-project`} projects={projects} defaultValue={values?.project_id} error={errors?.project_id?.[0]} />
      <Field help="Enter the person's full name as you want it on reports and letters." {...shared("full_name")} label="Full name" placeholder="Priya Sharma" required maxLength={120} />
      <Field help="Optional. Your company's ID for this person, if you use one." {...shared("employee_id")} label="Employee ID (optional)" placeholder="1024" maxLength={40} />
      <Field help="Meetings before this date never count as missed."
        {...shared("start_date")}
        label="Start date"
        hint="Blank means today. Meetings before this date never count as missed."
        type="date"
      />
      <SelectField help="A tech lead helps run this project and sees its pages. View lets them look; Edit lets them change things."
        id={`${id}-level`}
        name="level"
        label="Tech lead"
        hint="View or Edit also lets them see or change this project."
        options={Object.entries(accessLevels).map(([value, label]) => ({ value, label }))}
        defaultValue={values?.level ?? "none"}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">Make employee</SubmitButton>
      </div>
    </form>
  );
}
