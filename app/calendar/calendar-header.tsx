"use client";

import { Plus } from "lucide-react";
import { FormDialog } from "@/components/form-dialog";
import { PageHeaderView } from "@/components/page-header-view";
import type { ReactNode } from "react";
import { SharingForm } from "@/components/sharing-form";
import { Button } from "@/components/ui/button";
import { newEventTimes } from "@/lib/calendar";
import type { Sharing } from "@/lib/sharing";
import { EventForm, type EventFormProps } from "./event-form";
import { Subscribe } from "./subscribe";

type Props = {
  date: string;
  now: string;
  form: EventFormProps;
  usual: { sharing: Sharing; people: string[]; asBusy: boolean };
  linkMade: string | null;
  timezone: string;
  zone: string;
  level?: 1 | 2;
};

export function CalendarHeader({ date, now, form, usual, linkMade, timezone, zone, help, level }: Props & { help: ReactNode }) {
  return (
    <PageHeaderView help={help}
      level={level}
      title="Calendar"
      description={`Your events, those others share with you, your projects' meetings and your to-do dates. Times are in ${zone}.`}
      actions={
        <>
          <Subscribe made={linkMade} timezone={timezone} />
          <FormDialog
            trigger={<Button variant="outline">Sharing</Button>}
            title="Who can see my events"
            description="For every event that has no setting of its own, also earlier ones. Others can only read them."
          >
            {(close) => <SharingForm kind="event" people={form.sharing.people} hasTeam={form.sharing.hasTeam} canBeBusy initial={usual} onDone={close} />}
          </FormDialog>
          <FormDialog
            trigger={
              <Button>
                <Plus aria-hidden="true" />
                New event
              </Button>
            }
            title="New event"
          >
            {(close) => <EventForm {...form} times={newEventTimes(date, now)} onDone={close} />}
          </FormDialog>
        </>
      }
    />
  );
}
