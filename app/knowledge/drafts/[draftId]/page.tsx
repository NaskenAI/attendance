import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { Status } from "@/components/status";
import { ToastFromAddress } from "@/components/toast-from-address";
import { markOpened } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { draftStatuses } from "@/lib/knowledge";
import { getDraft, getScopes, signImages } from "@/lib/knowledge-data";
import { Markdown } from "@/lib/markdown";
import { getClock } from "@/lib/time-data";
import { updateDraft } from "../../actions";
import { DiffView } from "../../diff-view";
import { Editor } from "../../editor";
import { Review, SendForReview } from "./review";

export const metadata: Metadata = { title: "Draft" };

export default async function DraftPage({ params, searchParams }: PageProps<"/knowledge/drafts/[draftId]">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).draftId);
  if (!id.success) notFound();
  const draft = await getDraft(id.data);
  if (!draft) notFound();
  await markOpened("knowledge_draft", draft.id);
  const [{ timezone }, images, scopes] = await Promise.all([getClock(), signImages(draft.body), draft.page_id ? null : getScopes()]);
  const status = draftStatuses[draft.status];
  const editable = draft.mine && (draft.status === "draft" || draft.status === "changes_requested");
  const suggestion = Boolean(draft.page_id);
  // Written on an older version: someone published a change since.
  const stale = Boolean(draft.current && draft.base_version !== null && draft.base_version < draft.current.version);
  return (
    <div className="max-w-4xl space-y-6">
      {(await searchParams).saved === "1" && <ToastFromAddress message="Draft saved" />}
      <PageHeader
        title={draft.title}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }, draft.mine ? { href: "/knowledge/drafts", label: "My drafts" } : { href: "/knowledge/review", label: "To review" }]}
        description={`${suggestion ? "Suggested edit" : "New page"} by ${draft.mine ? "you" : (draft.writer ?? "someone who left")}, for ${draft.project ?? "the company"}, in ${draft.section}.`}
      />
      <div className="space-y-1">
        <Status tone={status.tone}>{status.label}</Status>
        {draft.review_note && (
          <p className="break-words whitespace-pre-line">
            {draft.reviewed_by ?? "A manager"}
            {draft.reviewed_at ? `, ${formatDateTime(draft.reviewed_at, timezone)}` : ""}: {draft.review_note}
          </p>
        )}
        {draft.published_page_id && (
          <Link className="link" href={`/knowledge/${draft.published_page_id}`}>
            Open the published page
          </Link>
        )}
        {draft.note && <p className="break-words text-muted-foreground">Writer&apos;s note: {draft.note}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {editable && <SendForReview id={draft.id} />}
        {draft.can_review && (
          <>
            <Review id={draft.id} decision="publish" suggestion={suggestion} stale={stale} />
            <Review id={draft.id} decision="changes" suggestion={suggestion} />
            <Review id={draft.id} decision="decline" suggestion={suggestion} />
          </>
        )}
      </div>
      {stale && draft.current && draft.status === "submitted" && (
        <Status tone="warn">
          The page changed since this suggestion was written, from version {draft.base_version} to version {draft.current.version}.{" "}
          <Link className="link" href={`/knowledge/${draft.page_id}/history?a=${draft.base_version}&b=${draft.current.version}`}>
            Compare the versions
          </Link>
        </Status>
      )}
      {draft.current ? (
        <>
          <h2 className="text-base font-medium">What it changes on the page as it is now</h2>
          {draft.current.title !== draft.title && (
            <p>
              Title from &ldquo;{draft.current.title}&rdquo; to &ldquo;{draft.title}&rdquo;.
            </p>
          )}
          <DiffView before={draft.current.body} after={draft.body} label="Suggested changes" />
        </>
      ) : null}
      <h2 className="text-base font-medium">{suggestion ? "As it would read" : "The page"}</h2>
      <div className="rounded-md border p-4">
        <Markdown source={draft.body} images={images} />
      </div>
      {editable && (
        <section aria-labelledby="edit-draft" className="space-y-3 border-t pt-6">
          <h2 id="edit-draft" className="text-base font-medium">
            Edit the draft
          </h2>
          <Editor
            action={updateDraft.bind(null, draft.id)}
            initial={{ title: draft.title, body: draft.body, note: draft.note ?? "", section_id: draft.section_id }}
            sections={scopes?.sections}
            askNote
            imageScope={draft.project_id}
            button="Save draft"
          />
        </section>
      )}
    </div>
  );
}
