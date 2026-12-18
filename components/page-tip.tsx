import { PageTipBox } from "@/components/page-tip-box";
import { getAttention } from "@/lib/attention-data";
import { pageTips, type PageTipId } from "@/lib/tips";

/**
 * The first-visit tip for a page, unless the person dismissed it or turned tips off. It reads the same answer as the
 * sidebar and the bell, so it adds no database call.
 */
export async function PageTip({ id }: { id: PageTipId }) {
  const { show_tips, dismissed } = await getAttention();
  if (!show_tips || dismissed.includes(id)) return null;
  return <PageTipBox id={id} {...pageTips[id]} />;
}
