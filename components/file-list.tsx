"use client";

import { FolderOpen, Pencil, Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { deleteFile, saveFile, type FileFormState } from "@/app/files/actions";
import { SubmitButton } from "@/components/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Field, FieldFrame, FormMessage, SelectField } from "@/components/field";
import { fileCells, fileColumns, fileValues } from "@/components/file-rows";
import { FormDialog, thenDone, useDialogParam } from "@/components/form-dialog";
import { IconButton } from "@/components/icon-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fileKinds, filterFiles, type ProjectFile } from "@/lib/files";

type Props = { projectId: string; files: ProjectFile[]; timeZone: string; canAdd: boolean };

const kindOptions = Object.entries(fileKinds).map(([value, label]) => ({ value, label }));

/** A project's file links. "?add=link" opens the form for a new one. */
export function FileList({ projectId, files, timeZone, canAdd }: Props) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const adding = useDialogParam("add", "link");
  const shown = filterFiles(files, search, kind);
  const add = canAdd && <Button onClick={() => adding.onOpenChange(true)}>Add a link</Button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="max-w-[75ch] text-muted-foreground">
          Links don&apos;t give access. Share the file or folder in Google Drive with the people who need it.
        </p>
        {files.length > 0 && add}
      </div>
      {canAdd && (
        <FormDialog {...adding} title="Add a link">
          {(close) => <FileForm projectId={projectId} onDone={close} />}
        </FormDialog>
      )}
      {files.length === 0 ? (
        <EmptyState icon={FolderOpen} text="No files have been added yet" action={add} />
      ) : (
        <>
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <FieldFrame help="Find files by words in their title or description." id="file-search" label="Search files">
              <Input id="file-search" aria-describedby="file-search-help" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            </FieldFrame>
            <SelectField help="Show only one type of file."
              id="file-filter"
              label="Show"
              value={kind}
              onValueChange={setKind}
              options={[{ value: "", label: "Every type" }, ...kindOptions]}
            />
          </div>
          {shown.length === 0 ? (
            <p role="status" className="text-muted-foreground">
              No files match.
            </p>
          ) : (
            <DataTable
              caption="Files"
              sorted={3}
              columns={[...fileColumns, { label: "Change", hideLabel: true, numeric: true }]}
              rows={shown.map((file) => ({
                key: file.id,
                values: fileValues(file),
                cells: [
                  ...fileCells(file, timeZone),
                  file.can_edit ? <FileActions key="actions" projectId={projectId} file={file} /> : null,
                ],
              }))}
            />
          )}
        </>
      )}
    </div>
  );
}

function FileActions({ projectId, file }: { projectId: string; file: ProjectFile }) {
  return (
    <div className="flex md:justify-end">
      <FormDialog trigger={<IconButton icon={Pencil} label={`Edit ${file.title}`} />} title="Edit link">
        {(close) => <FileForm projectId={projectId} file={file} onDone={close} />}
      </FormDialog>
      <ConfirmDialog
        trigger={<IconButton icon={Trash2} label={`Delete ${file.title}`} />}
        title="Delete link?"
        description={`“${file.title}” is removed from this list. The file itself is not touched.`}
        confirmLabel="Delete link"
        pendingLabel="Deleting…"
        destructive
        done="Link deleted"
        action={() => deleteFile(file.id)}
      />
    </div>
  );
}

type FileFormProps = { projectId: string; file?: ProjectFile; onDone: () => void };

function FileForm({ projectId, file, onDone }: FileFormProps) {
  const [state, action] = useActionState<FileFormState, FormData>(
    thenDone(saveFile.bind(null, projectId, file?.id ?? null), onDone),
    { values: file },
  );
  const { values, errors } = state;
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field help="A short name people will recognise, such as Design spec."
        name="title"
        label="Title"
        required
        maxLength={150}
        autoComplete="off"
        defaultValue={values?.title}
        error={errors?.title?.[0]}
      />
      <Field help="One line on what the file is for."
        name="purpose"
        label="What it's for"
        required
        multiline
        maxLength={500}
        defaultValue={values?.purpose}
        error={errors?.purpose?.[0]}
      />
      <SelectField help="The kind of file, so people can filter by it." id="kind" name="kind" label="Type" options={kindOptions} defaultValue={values?.kind ?? "other"} />
      <Field help="The full web address of the file, starting with https://."
        name="url"
        label="Link"
        hint="Starts with https://"
        type="url"
        required
        autoComplete="off"
        defaultValue={values?.url}
        error={errors?.url?.[0]}
      />
      <FormMessage state={{ message: state.message }} />
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving…">{file ? "Save link" : "Add link"}</SubmitButton>
      </div>
    </form>
  );
}
