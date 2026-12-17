"use client";

import { useActionState, useState } from "react";
import { deleteFile, saveFile, type FileFormState } from "@/app/files/actions";
import { SubmitButton } from "@/components/button";
import { buttonClass } from "@/components/button-styles";
import { controlClass, Field, FormMessage } from "@/components/field";
import { formatDateTime } from "@/lib/dates";
import { domainOf, fileKinds, filterFiles, safeUrl, type ProjectFile } from "@/lib/files";

type Props = { projectId: string; files: ProjectFile[]; timeZone: string; adding?: boolean };

export function FileList({ projectId, files, timeZone, adding }: Props) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  // What was saved last: a file's id, or "new". One at a time, so an older message never stays on.
  const [saved, setSaved] = useState<{ id: string; message: string } | null>(null);
  const shown = filterFiles(files, search, kind);

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-line bg-surface p-3">
        Links don&apos;t give access. Share the file or folder in Google Drive with the people who need it.
      </p>
      <details open={adding} className="rounded-lg border border-line bg-surface px-4">
        <summary className="min-h-11 cursor-pointer py-2.5 font-medium">Add a link</summary>
        <div className="pb-4">
          <FileForm projectId={projectId} onSaved={(message) => setSaved({ id: "new", message })} />
          <FormMessage saved={saved?.id === "new" ? saved.message : undefined} />
        </div>
      </details>
      {files.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="file-search" className="font-medium">
              Search files
            </label>
            <input
              id="file-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={`mt-1 ${controlClass}`}
            />
          </div>
          <div>
            <label htmlFor="file-filter" className="font-medium">
              Show
            </label>
            <select
              id="file-filter"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className={`mt-1 ${controlClass}`}
            >
              <option value="">Every type</option>
              <KindOptions />
            </select>
          </div>
        </div>
      )}
      {shown.length === 0 ? (
        <p role="status" className="text-muted">
          {files.length === 0 ? "No files have been added yet." : "No files match."}
        </p>
      ) : (
        <ul aria-label="Files" className="divide-y divide-line rounded-lg border border-line bg-surface">
          {shown.map((file) => (
            <li key={file.id} className="space-y-1 px-4 py-3 break-words">
              {editing === file.id ? (
                <FileForm
                  projectId={projectId}
                  file={file}
                  onSaved={(message) => {
                    setSaved({ id: file.id, message });
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <FileDetails
                    file={file}
                    timeZone={timeZone}
                    onEdit={() => {
                      setSaved(null);
                      setEditing(file.id);
                    }}
                  />
                  <FormMessage saved={saved?.id === file.id ? saved.message : undefined} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function KindOptions() {
  return Object.entries(fileKinds).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

function FileDetails({ file, timeZone, onEdit }: { file: ProjectFile; timeZone: string; onEdit: () => void }) {
  const [state, remove] = useActionState(() => deleteFile(file.id), {});
  const url = safeUrl(file.url);
  return (
    <>
      <p>
        {url ? (
          <>
            <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">
              {file.title}
            </a>{" "}
            <span className="text-sm text-muted">({domainOf(url)})</span>
          </>
        ) : (
          <span className="font-semibold">{file.title}</span>
        )}
      </p>
      <p className="whitespace-pre-line">{file.purpose}</p>
      <p className="text-sm text-muted">
        {fileKinds[file.kind]} · Added by {file.added_by_name || "someone who left"},{" "}
        {formatDateTime(file.created_at, timeZone)}
      </p>
      {file.can_edit && (
        <div className="flex flex-wrap gap-3 pt-1">
          <button type="button" onClick={onEdit} aria-label={`Edit ${file.title}`} className={buttonClass("secondary")}>
            Edit
          </button>
          <form
            action={remove}
            onSubmit={(event) => {
              if (!window.confirm(`Delete the link "${file.title}"? The file itself is not touched.`)) event.preventDefault();
            }}
          >
            <SubmitButton variant="secondary" aria-label={`Delete ${file.title}`} pendingLabel="Deleting…">
              Delete
            </SubmitButton>
          </form>
        </div>
      )}
      {state.message && <FormMessage message={state.message} />}
    </>
  );
}

type FileFormProps = {
  projectId: string;
  file?: ProjectFile;
  onSaved: (message: string) => void;
  onCancel?: () => void;
};

function FileForm({ projectId, file, onSaved, onCancel }: FileFormProps) {
  const save = async (previous: FileFormState, formData: FormData) => {
    const next = await saveFile(projectId, file?.id ?? null, previous, formData);
    if (next.saved) onSaved(next.saved);
    return next;
  };
  const [state, action] = useActionState<FileFormState, FormData>(save, { values: file });
  const { values, errors } = state;
  const id = (name: string) => `${file?.id ?? "new"}-${name}`;
  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      <Field
        name="title"
        id={id("title")}
        label="Title"
        required
        maxLength={150}
        autoComplete="off"
        defaultValue={values?.title}
        error={errors?.title?.[0]}
      />
      <Field
        name="purpose"
        id={id("purpose")}
        label="What it's for"
        required
        multiline
        maxLength={500}
        defaultValue={values?.purpose}
        error={errors?.purpose?.[0]}
      />
      <div>
        <label htmlFor={id("kind")} className="font-medium">
          Type
        </label>
        <select
          // React resets a form after its action runs. A new key keeps the choice.
          key={JSON.stringify(values)}
          id={id("kind")}
          name="kind"
          defaultValue={values?.kind ?? "other"}
          className={`mt-1 ${controlClass}`}
        >
          <KindOptions />
        </select>
      </div>
      <Field
        name="url"
        id={id("url")}
        label="Link"
        hint="Starts with https://"
        type="url"
        required
        autoComplete="off"
        defaultValue={values?.url}
        error={errors?.url?.[0]}
      />
      <div className="flex flex-wrap gap-3">
        <SubmitButton pendingLabel="Saving…">{file ? "Save link" : "Add link"}</SubmitButton>
        {onCancel && (
          <button type="button" onClick={onCancel} className={buttonClass("secondary")}>
            Cancel
          </button>
        )}
      </div>
      <FormMessage message={state.message} />
    </form>
  );
}
