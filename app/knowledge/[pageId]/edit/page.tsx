import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { getKnowledgePage } from "@/lib/knowledge-data";
import { editPage } from "../../actions";
import { Editor } from "../../editor";

export const metadata: Metadata = { title: "Edit page" };

/** People who publish here edit; anyone else suggests an edit, a full copy with their changes, for review. */
export default async function EditKnowledgePage({ params, searchParams }: PageProps<"/knowledge/[pageId]/edit">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).pageId);
  if (!id.success) notFound();
  const page = await getKnowledgePage(id.data);
  if (!page) notFound();
  const answerId = z.uuid().safeParse((await searchParams).answer);
  const answer = page.can_publish && answerId.success ? page.questions.flatMap(({ answers }) => answers).find(({ id: one }) => one === answerId.data) : undefined;
  const question = answer && page.questions.find(({ answers }) => answers.includes(answer));
  const body = answer && question ? `${page.body.trimEnd()}\n\n**${question.body.replace(/\s+/g, " ").trim()}**\n\n${answer.body}\n` : page.body;
  return (
    <div className="space-y-6">
      <PageHeader
        title={page.can_publish ? `Edit: ${page.title}` : `Suggest an edit: ${page.title}`}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }, { href: `/knowledge/${page.id}`, label: page.title }]}
        description={
          page.can_publish
            ? answer
              ? "The answer is added at the end. Move or reword it, then save."
              : "Saving publishes a new version. Earlier versions stay in History."
            : "Change what you think is wrong or missing. A manager reviews it, and you see the outcome under My drafts."
        }
      />
      <Editor
        action={editPage.bind(null, page.id, page.version, page.can_publish, answer?.id ?? null)}
        initial={{ title: page.title, body }}
        askChange={page.can_publish}
        askNote={!page.can_publish}
        imageScope={page.project_id}
        button={page.can_publish ? "Publish changes" : "Save suggestion"}
      />
    </div>
  );
}
