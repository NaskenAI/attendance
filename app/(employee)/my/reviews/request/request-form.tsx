"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FieldLegend, FormMessage } from "@/components/field";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { MAX_NOTE, MAX_REVIEWERS, pullSize, type ReviewOptions } from "@/lib/reviews";
import { requestReview } from "../actions";

const listClass = "divide-y divide-row-line border-y";
const rowClass = "flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-muted has-disabled:cursor-not-allowed";

/** emails_left is null when email isn't set up: the request is then only in the app. */
export function RequestForm({ pulls, teammates, requests_left, emails_left }: ReviewOptions & { emails_left: number | null }) {
  const [state, action] = useActionState(requestReview, {});
  const [pullId, setPullId] = useState(pulls.length === 1 ? pulls[0].id : "");
  const [picked, setPicked] = useState<string[]>([]);
  const current = pulls.find(({ id }) => id === pullId);
  const asked = current?.asked ?? [];
  const onGitHub = current?.on_github ?? [];
  // Someone picked for one pull request may already have been asked about another.
  const chosen = picked.filter((id) => !asked.includes(id) && !onGitHub.includes(id));
  const emailing = emails_left !== null;
  const most = Math.min(MAX_REVIEWERS, requests_left);

  return (
    <form action={action} className="space-y-6">
      <fieldset className="space-y-2">
        <FieldLegend id="pull" className="mb-1" label="Pull request" help="The open pull request you want reviewed." required />
        <input type="hidden" name="pull" value={pullId} />
        <RadioGroup value={pullId} aria-label="Pull request" aria-describedby="pull-help" className={listClass}>
          {pulls.map((pull) => (
            <label key={pull.id} className={rowClass}>
              {/* onClick, because Radix also reports React's reset of the form as a change. */}
              <RadioGroupItem value={pull.id} onClick={() => setPullId(pull.id)} />
              <span className="min-w-0 break-words">
                {pull.title}
                <span className="block text-xs text-muted-foreground">
                  {pull.repo}#{pull.number}, {pullSize(pull)}
                  {pull.draft && ", draft"}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
        {state.errors?.pull && <p className="text-xs text-destructive">{state.errors.pull[0]}</p>}
      </fieldset>

      <fieldset className="space-y-2" aria-describedby="reviewers-hint">
        <FieldLegend id="reviewers" className="mb-1" label="Reviewers" help="Teammates who should review it. They see it under Reviews and on Home, and get an email with a link when email is set up." required />
        {chosen.map((id) => (
          <input key={id} type="hidden" name="reviewers" value={id} />
        ))}
        {teammates.length === 0 ? (
          <p className="text-muted-foreground">There is nobody else on your project to ask.</p>
        ) : (
          <ul className={`${listClass} max-h-80 overflow-y-auto`}>
            {teammates.map(({ id, name, has_email, connected }) => {
              const blocked = onGitHub.includes(id) ? "Already asked on GitHub" : asked.includes(id) ? "Asked in the last 24 hours" : null;
              const note =
                blocked ??
                (!connected
                  ? "Hasn't connected GitHub, so their review won't show here"
                  : emailing && !has_email
                    ? "Has no email address here, so they'll see it only in the app"
                    : null);
              const checked = chosen.includes(id);
              return (
                <li key={id}>
                  <label className={rowClass}>
                    <Checkbox
                      aria-describedby="reviewers-help"
                      checked={checked}
                      disabled={blocked !== null || (!checked && chosen.length >= most)}
                      onClick={() => setPicked(checked ? chosen.filter((other) => other !== id) : [...chosen, id])}
                    />
                    <span className="min-w-0 break-words">
                      {name}
                      {note && <span className="block text-xs text-muted-foreground">{note}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p id="reviewers-hint" aria-live="polite" className={`text-xs ${requests_left === 0 ? "text-destructive" : "text-muted-foreground"}`}>
          {requests_left === 0
            ? "You have sent your 10 requests for today. The limit starts again at midnight UTC."
            : `Choose up to ${most}. You can send ${requests_left} more ${requests_left === 1 ? "request" : "requests"} today.`}
          {emailing && requests_left > 0 && emails_left < chosen.length && " The site can't send that many emails today, so they'll see it only in the app."}
        </p>
        {state.errors?.reviewers && <p className="text-xs text-destructive">{state.errors.reviewers[0]}</p>}
      </fieldset>

      {/* The note is only ever in the email, so without email there is nowhere for it to go. */}
      {emailing ? (
        <Field
          help="Anything the reviewers should know first, such as what to look at."
          label="Note (optional)"
          name="note"
          multiline
          rows={4}
          maxLength={MAX_NOTE}
          defaultValue={state.values?.note}
          hint={`Up to ${MAX_NOTE} characters. It goes in the email and isn't kept on this site.`}
          error={state.errors?.note?.[0]}
        />
      ) : (
        <input type="hidden" name="note" value="" />
      )}
      <div className="space-y-2">
        <SubmitButton pendingLabel="Sending…" disabled={!pullId || chosen.length === 0 || chosen.length > most}>
          Send review request
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
