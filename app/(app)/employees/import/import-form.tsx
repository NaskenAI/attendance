"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { SubmitButton } from "@/components/button";
import { FieldFrame, ListHint } from "@/components/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { checkEmployees, MAX_IMPORT_ROWS, parseEmployees, type ExistingEmployee } from "@/lib/employee-import";
import { importEmployees } from "../actions";

const MAX_FILE_BYTES = 1_000_000;

/** Excel on Windows often saves CSV files in an older encoding than UTF-8. */
async function readText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function ImportForm({ projectId, existing }: { projectId: string; existing: ExistingEmployee[] }) {
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState("");
  // Lines where the admin changed the tick from its default.
  const [changed, setChanged] = useState<ReadonlySet<number>>(new Set());

  const rows = useMemo(() => checkEmployees(parseEmployees(text), existing), [text, existing]);
  // Possible duplicates start unticked, so adding one is always deliberate.
  const isChosen = (row: (typeof rows)[number]) => !row.error && Boolean(row.warning) === changed.has(row.line);
  const chosen = rows.filter(isChosen);
  const errors = rows.filter((row) => row.error).length;
  const warnings = rows.filter((row) => row.warning).length;
  const tooMany = chosen.length > MAX_IMPORT_ROWS;

  const [state, action] = useActionState(
    () => importEmployees(projectId, chosen.map(({ full_name, employee_id, email }) => ({ full_name, employee_id, email }))),
    null,
  );

  function replaceText(value: string) {
    setText(value);
    setChanged(new Set());
    setFileError("");
  }

  async function chooseFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // Lets the same file be chosen again after a fix.
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError("That file is too large. Choose a CSV file under 1 MB.");
      return;
    }
    const content = await readText(file);
    if (content.includes("\0")) {
      setFileError("That is not a CSV file. In Excel, use Save As and choose CSV.");
      return;
    }
    replaceText(content);
  }

  // Someone quick, or on a slow connection, can choose a file before this page is ready to hear about it.
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (fileInput.current?.files?.length) void chooseFile(fileInput.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once, for a file chosen before this ran
  }, []);

  return (
    <form action={action} className="space-y-6">
      <div className="max-w-xl space-y-4">
        <FieldFrame help="One person per line: their employee ID, a comma, then their full name."
          id="list"
          label="Paste employees, one per line"
          hint="Use “name” or “employee ID, name”. An email at the end of a line is optional. You can also paste these columns from a spreadsheet."
        >
          <Textarea
            id="list"
            aria-describedby="list-help list-hint"
            rows={8}
            value={text}
            onChange={(event) => replaceText(event.target.value)}
            placeholder={"101, Asha Rao\n102, Vikram Shetty"}
            autoComplete="off"
            spellCheck={false}
          />
        </FieldFrame>
        <FieldFrame help="A CSV file with the same columns, if you have the list in a spreadsheet."
          id="file"
          label="Or choose a CSV file"
          hint="If the first row has headings, “Name”, “Employee ID” and “Email” are used and other columns are ignored."
          error={fileError}
        >
          <Input
            ref={fileInput}
            id="file"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-describedby="file-help file-hint"
            onChange={(event) => chooseFile(event.currentTarget)}
            className="py-1"
          />
        </FieldFrame>
      </div>

      {rows.length > 0 && (
        <section aria-labelledby="preview" className="space-y-3">
          <h2 id="preview" className="text-base font-medium">
            Preview
          </h2>
          <p aria-live="polite">
            {chosen.length} to add
            {warnings > 0 && `, ${warnings} possible ${warnings === 1 ? "duplicate" : "duplicates"}`}
            {errors > 0 && `, ${errors} with errors`}.
            {warnings > 0 && " Possible duplicates are left out unless you tick them."}
          </p>
          <ListHint id="preview-row" text="Ticked rows are added. Untick anyone you don't want to add." />
          <ul className="divide-y divide-row-line rounded-lg border bg-card">
            {rows.map((row) => (
              <li key={row.line}>
                <label className="flex min-h-12 items-start gap-3 px-4 py-3">
                  <Checkbox
                    aria-describedby="preview-row-help"
                    checked={isChosen(row)}
                    disabled={Boolean(row.error)}
                    onCheckedChange={() =>
                      setChanged((lines) => {
                        const next = new Set(lines);
                        if (!next.delete(row.line)) next.add(row.line);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {row.full_name || "(no name)"}
                    {row.employee_id && <span className="text-muted-foreground"> ({row.employee_id})</span>}
                    {row.email && <span className="block text-xs text-muted-foreground">{row.email}</span>}
                    {row.error && (
                      <span className="block text-destructive">
                        Error on line {row.line}: {row.error}
                      </span>
                    )}
                    {row.warning && <span className="block text-warn">Possible duplicate: {row.warning}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {tooMany && <p className="text-destructive">Add up to {MAX_IMPORT_ROWS} employees at a time.</p>}
          <SubmitButton pendingLabel="Adding…" disabled={chosen.length === 0 || tooMany}>
            Add {chosen.length} {chosen.length === 1 ? "employee" : "employees"}
          </SubmitButton>
        </section>
      )}
      <p aria-live="polite" className="font-medium text-destructive">
        {state?.error}
      </p>
    </form>
  );
}
