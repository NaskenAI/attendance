import type { ComponentProps, ReactNode } from "react";
import { PageHeaderView } from "@/components/page-header-view";
import { PageHelp } from "@/components/page-help";
import type { HelpPart } from "@/lib/guide";

export type { Crumb } from "@/components/page-header-view";

type Props = Omit<ComponentProps<typeof PageHeaderView>, "help"> & {
  /** The part of the guide that the "?" beside the title opens, or a "?" made elsewhere. */
  help?: HelpPart | ReactNode;
};

/** The top of a page, with its "?" that opens the guide. A client component uses PageHeaderView instead. */
export function PageHeader({ help, ...props }: Props) {
  return <PageHeaderView {...props} help={typeof help === "string" ? <PageHelp part={help as HelpPart} /> : help} />;
}
