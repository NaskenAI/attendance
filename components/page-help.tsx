import { HelpPanel } from "@/components/help-panel";
import { getViewer } from "@/lib/auth";
import { canReadGuide, howTo, type HelpPart } from "@/lib/guide";
import { readGuideSection } from "@/lib/guide-content";
import { Markdown } from "@/lib/markdown";

/** The "?" in a page's header: the part of the guide that explains the page, in a side panel. Nothing for a part the viewer may not read. */
export async function PageHelp({ part }: { part: HelpPart }) {
  const address = howTo[part];
  const viewer = await getViewer();
  const profile = viewer?.profile;
  if (!profile || !canReadGuide(address.split("#")[0].split("/").at(-1) ?? "", { role: profile.role, lead: Boolean(profile.lead) })) return null;
  const section = await readGuideSection(address);
  if (!section) return null;
  return (
    <HelpPanel title={section.title} address={address}>
      <Markdown source={section.body} sameTab />
    </HelpPanel>
  );
}
