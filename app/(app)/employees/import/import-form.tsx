"use client";

import { useActionState, useMemo, useState } from "react";
import { SubmitButton } from "@/components/button";
import { controlClass } from "@/components/field";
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

  return (
    <form action={action} className="space-y-5">
      <div className="max-w-xl space-y-4">
        <div>
          <label htmlFor="list" className="font-medium">
            Paste employees, one per line
          </label>
          <p id="list-hint" className="text-sm text-muted">
            Use “name” or “employee ID, name”. An email at the end of a line is optional. You can also paste these columns
            from a spreadsheet.
          </p>
          <textarea
            id="list"
            aria-describedby="list-hint"
            rows={8}
            value={text}
            onChange={(event) => replaceText(event.target.value)}
            placeholder={"101, Asha Rao\n102, Vikram Shetty"}
            autoComplete="off"
            spellCheck={false}
            className={`mt-1 ${controlClass}`}
          />
        </div>
        <div>
          <label htmlFor="file" className="font-medium">
            Or choose a CSV file
          </label>
          <p id="file-hint" className="text-sm text-muted">
            If the first row has headings, “Name”, “Employee ID” and “Email” are used and other columns are ignored.
          </p>
          <input
            id="file"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-describedby="file-hint"
            onChange={(event) => chooseFile(event.currentTarget)}
            className={`mt-1 ${controlClass}`}
          />
          <p aria-live="polite" className="mt-1 text-sm text-danger">
            {fileError}
          </p>
        </div>
      </div>

      {rows.length > 0 && (
        <section aria-labelledby="preview" className="space-y-3">
          <h2 id="preview" className="text-lg font-semibold">
            Preview
          </h2>
          <p aria-live="polite">
            {chosen.length} to add
            {warnings > 0 && `, ${warnings} possible ${warnings === 1 ? "duplicate" : "duplicates"}`}
            {errors > 0 && `, ${errors} with errors`}.
            {warnings > 0 && " Possible duplicates are left out unless you tick them."}
          </p>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {rows.map((row) => (
              <li key={row.line}>
                <label className="flex min-h-12 items-start gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0 accent-accent"
                    checked={isChosen(row)}
                    disabled={Boolean(row.error)}
                    onChange={() =>
                      setChanged((lines) => {
                        const next = new Set(lines);
                        if (!next.delete(row.line)) next.add(row.line);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {row.full_name || "(no name)"}
                    {row.employee_id && <span className="text-muted"> · {row.employee_id}</span>}
                    {row.email && <span className="text-muted"> · {row.email}</span>}
                    {row.error && (
                      <span className="block text-sm text-danger">
                        Error on line {row.line}: {row.error}
                      </span>
                    )}
                    {row.warning && <span className="block text-sm font-medium">Possible duplicate: {row.warning}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {tooMany && <p className="text-danger">Add up to {MAX_IMPORT_ROWS} employees at a time.</p>}
          <SubmitButton pendingLabel="Adding…" disabled={chosen.length === 0 || tooMany}>
            Add {chosen.length} {chosen.length === 1 ? "employee" : "employees"}
          </SubmitButton>
        </section>
      )}
      <p aria-live="polite" className="font-medium text-danger">
        {state?.error}
      </p>
    </form>
  );
}
