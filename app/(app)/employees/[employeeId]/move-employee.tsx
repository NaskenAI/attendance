"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FormMessage } from "@/components/field";
import { FormDialog, thenDone } from "@/components/form-dialog";
import { ProjectSelect } from "@/components/project-select";
import { Button } from "@/components/ui/button";
import { moveEmployee, type MoveEmployeeState } from "../actions";

type Props = {
  id: string;
  name: string;
  project: string;
  /** The other active projects the viewer can change. */
  projects: { id: string; name: string }[];
  /** The earliest and latest move dates. */
  startDate: string;
  today: string;
};

/** Asks where to and from when, and says what happens. */
export function MoveEmployee(props: Props) {
  const { name, project } = props;
  return (
    <FormDialog
      trigger={<Button variant="outline">Move to another project</Button>}
      title={`Move ${name} to another project?`}
      description={`Attendance and reports before the move date stay with ${project}, where they are shown as moved. From that date ${project} no longer expects them, and the new project does. They keep their sign-in, employee ID, GitHub account and whole history. A draft report for this week goes with them, a submitted one stays. Any tech lead level they have on ${project} ends.`}
    >
      {(close) => <MoveForm {...props} onDone={close} />}
    </FormDialog>
  );
}

function MoveForm({ id, name, projects, startDate, today, onDone }: Props & { onDone: () => void }) {
  const [state, action] = useActionState<MoveEmployeeState, FormData>(thenDone(moveEmployee.bind(null, id), onDone, `${name} moved`), {
    values: { date: today },
  });
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      <ProjectSelect id="move-project" projects={projects} defaultValue={values?.project_id} error={errors?.project_id?.[0]} />
      <Field help="Their first day on the new project. Meetings before it stay with the old one."
        name="date"
        id="move-date"
        label="Move date"
        hint="Their first day on the new project. Meetings there before this date never count as missed."
        type="date"
        min={startDate}
        max={today}
        defaultValue={values?.date}
        error={errors?.date?.[0]}
      />
      <FormMessage state={state} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Moving…">Move employee</SubmitButton>
      </div>
    </form>
  );
}
