"use client";

import { FormDialog } from "@/components/form-dialog";
import { PageHeader } from "@/components/page-header";
import type { SharingProps } from "@/components/sharing-fields";
import { SharingForm } from "@/components/sharing-form";
import { Tabs } from "@/components/tabs";
import { Button } from "@/components/ui/button";

type Props = { current: "mine" | "shared"; sharing: Omit<SharingProps, "error" | "follows"> };

export function ToDoHeader({ current, sharing }: Props) {
  return (
    <>
      <PageHeader
        title="To-dos"
        description="Your own list. Nobody can add to it, and nobody else sees it unless you share it."
        actions={
          <FormDialog
            trigger={<Button variant="outline">Sharing</Button>}
            title="Who can see my to-dos"
            description="For every to-do that has no setting of its own, also earlier ones. Others can only read them."
          >
            {(close) => <SharingForm kind="to_do" {...sharing} onDone={close} />}
          </FormDialog>
        }
      />
      <Tabs
        label="To-dos"
        tabs={[
          { href: "/to-dos", label: "Mine", current: current === "mine" },
          { href: "/to-dos/shared", label: "Shared with me", current: current === "shared" },
        ]}
      />
    </>
  );
}
