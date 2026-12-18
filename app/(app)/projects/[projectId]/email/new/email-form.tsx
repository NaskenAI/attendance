"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FieldLegend, FormMessage } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { EmailFormState } from "../actions";

type Props = {
  send: (previous: EmailFormState, formData: FormData) => Promise<EmailFormState>;
  people: { id: string; name: string; email: string }[];
  /** The names of people who are left out because they have no address. */
  withoutEmail: string[];
  left: number;
};

export function EmailForm({ send, people, withoutEmail, left }: Props) {
  const [state, action] = useActionState(send, {});
  const [chosen, setChosen] = useState(() => new Set(people.map(({ id }) => id)));
  const all = chosen.size === people.length;
  const tooMany = chosen.size > left;
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  return (
    <form action={action} className="max-w-xl space-y-6">
      <fieldset className="space-y-2" aria-describedby="people-help people-notes">
        <FieldLegend id="people" className="mb-1" label="To" help="Tick everyone who should get the email. Their replies come back here." required />
        {[...chosen].map((id) => (
          <input key={id} type="hidden" name="people" value={id} />
        ))}
        <ul className="max-h-80 divide-y divide-row-line overflow-y-auto rounded-lg border bg-card">
          {people.map(({ id, name, email }) => (
            <li key={id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-muted">
                {/* onClick, because Radix also reports React's reset of the form as a change. */}
                <Checkbox aria-describedby="people-help" checked={chosen.has(id)} onClick={() => toggle(id)} />
                <span className="min-w-0 break-words">
                  {name}
                  <span className="block text-xs text-muted-foreground">{email}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant="outline" onClick={() => setChosen(new Set(all ? [] : people.map(({ id }) => id)))}>
            {all ? "Choose nobody" : "Choose everyone"}
          </Button>
          <p id="people-notes" aria-live="polite" className={tooMany ? "text-destructive" : "text-muted-foreground"}>
            {chosen.size} of {people.length} chosen. {left} {left === 1 ? "email" : "emails"} left today
            {tooMany ? ", so choose fewer people or wait until midnight UTC." : "."}
          </p>
        </div>
        {withoutEmail.length > 0 && (
          <p className="text-xs text-muted-foreground">Not listed, because they have no email address: {withoutEmail.join(", ")}.</p>
        )}
        {state.errors?.people && <p className="text-xs text-destructive">{state.errors.people[0]}</p>}
      </fieldset>
      <Field help="A short line saying what the email is about." label="Subject" placeholder="Friday demo moves to 3 pm" name="subject" required maxLength={200} defaultValue={state.values?.subject} error={state.errors?.subject?.[0]} />
      <Field help="Plain text. Replies come back to the project's Email tab."
        label="Message"
        name="message"
        multiline
        rows={10}
        required
        maxLength={10_000}
        defaultValue={state.values?.message}
        hint="Plain text. This site keeps no copy, so save your own if you need one."
        error={state.errors?.message?.[0]}
      />
      <div className="space-y-2">
        <SubmitButton pendingLabel="Sending…" disabled={chosen.size === 0 || tooMany}>
          {`Send to ${chosen.size} ${chosen.size === 1 ? "person" : "people"}`}
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
