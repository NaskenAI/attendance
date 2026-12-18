"use client";

import { Tag } from "lucide-react";
import { SubmitButton } from "@/components/button";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { LabelForm } from "@/components/label-form";
import { Button } from "@/components/ui/button";
import { setLabelArchived } from "@/app/time/actions";

export function Labels({ labels }: { labels: { id: string; name: string; archived: boolean }[] }) {
  return (
    <div className="space-y-3">
      {labels.length === 0 ? (
        <EmptyState icon={Tag} text="No labels yet" action={<NewLabel />} />
      ) : (
        <>
          <DataTable
            caption="My labels"
            columns={[{ label: "Label" }, { label: "Actions", hideLabel: true, wide: true }]}
            rows={labels
              .toSorted((a, b) => Number(a.archived) - Number(b.archived))
              .map((label) => ({
                key: label.id,
                cells: [
                  <span key="name">
                    {label.name}
                    {label.archived && <span className="block text-xs text-muted-foreground">Put away. Its time is kept.</span>}
                  </span>,
                  <div key="actions" className="flex flex-wrap gap-2 md:justify-end">
                    <FormDialog
                      trigger={
                        <Button variant="outline" aria-label={`Rename ${label.name}`}>
                          Rename
                        </Button>
                      }
                      title="Rename label"
                    >
                      {(close) => <LabelForm label={label} onDone={close} />}
                    </FormDialog>
                    <form action={setLabelArchived.bind(null, label.id, !label.archived)}>
                      <SubmitButton variant="outline" aria-label={`${label.archived ? "Use again" : "Put away"}: ${label.name}`}>
                        {label.archived ? "Use again" : "Put away"}
                      </SubmitButton>
                    </form>
                  </div>,
                ],
              }))}
          />
          <NewLabel />
        </>
      )}
    </div>
  );
}

function NewLabel() {
  return (
    <FormDialog trigger={<Button variant="outline">Add label</Button>} title="New label">
      {(close) => <LabelForm onDone={close} />}
    </FormDialog>
  );
}
