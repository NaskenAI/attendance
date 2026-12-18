import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { ToastFromAddress } from "@/components/toast-from-address";
import { Button } from "@/components/ui/button";
import { markOpened } from "@/lib/attention-data";
import { requireMember } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { getKnowledgePage, getScopes, signImages } from "@/lib/knowledge-data";
import { Markdown } from "@/lib/markdown";
import { getClock } from "@/lib/time-data";
import { ArchivePage, PageButton, QuestionForm, RequiredForm } from "./controls";

export const metadata: Metadata = { title: "Knowledge" };

export default async function KnowledgePageView({ params, searchParams }: PageProps<"/knowledge/[pageId]">) {
  await requireMember();
  const id = z.uuid().safeParse((await params).pageId);
  if (!id.success) notFound();
  const page = await getKnowledgePage(id.data);
  if (!page) notFound();
  await markOpened("knowledge_page", page.id);
  const query = await searchParams;
  const [{ timezone }, images, scopes] = await Promise.all([
    getClock(),
    signImages(page.body, ...page.questions.flatMap(({ answers }) => answers.map(({ body }) => body))),
    page.can_publish && !page.project_id ? getScopes() : null,
  ]);
  const publishable = scopes?.projects.filter(({ publishes }) => publishes).map(({ id: value, name }) => ({ value, label: name })) ?? null;
  const where = page.project ? `${page.project}, ${page.section}` : `Company, ${page.section}`;

  return (
    <article className="max-w-3xl space-y-6">
      {query.saved === "1" && <ToastFromAddress message="Page saved" />}
      {typeof query.restored === "string" && <ToastFromAddress message={`Version ${query.restored} restored as a new version`} />}
      <PageHeader
        title={page.title}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }]}
        description={`${where}. Written by ${page.author ?? "someone who left"}; last updated by ${page.updated_by ?? "someone who left"}, ${formatDateTime(page.updated_at, timezone)}.`}
      />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={`/knowledge/${page.id}/edit`}>{page.can_publish ? "Edit" : "Suggest an edit"}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={`/knowledge/${page.id}/history`}>History</Link>
        </Button>
        {page.can_publish && (
          <>
            <RequiredForm id={page.id} required={page.required} project={page.required_project_id} projects={page.project_id ? null : publishable} />
            {page.required && (
              <Button asChild variant="outline">
                <Link href={`/knowledge/${page.id}/readers`}>Who has read it</Link>
              </Button>
            )}
            <PageButton id={page.id} action="up" label="Move up" done="Moved up" />
            <PageButton id={page.id} action="down" label="Move down" done="Moved down" />
            <ArchivePage id={page.id} archived={page.archived} />
          </>
        )}
      </div>
      {page.archived && <p className="text-muted-foreground">This page is archived. Only people who publish here can see it.</p>}
      {page.required && <p className="text-muted-foreground">Required reading for {page.required === "everyone" ? (page.project ? "everyone on this project" : "everyone") : "one project's people"}.</p>}
      <Markdown source={page.body} images={images} />
      {page.must_confirm && !page.archived && (
        <section aria-labelledby="confirm" className="space-y-2 rounded-md border p-4">
          <h2 id="confirm" className="font-medium">
            Required reading
          </h2>
          {page.confirmed_at ? (
            <p>You confirmed you read this on {formatDateTime(page.confirmed_at, timezone)}.</p>
          ) : (
            <>
              <p>Please confirm once you have read this page.</p>
              <PageButton id={page.id} action="confirm" label="I have read this" done="Thanks for reading" variant="default" />
            </>
          )}
        </section>
      )}
      <section aria-labelledby="questions" className="space-y-4 border-t pt-6">
        <h2 id="questions" className="text-base font-medium">
          Questions ({page.questions.length})
        </h2>
        {page.questions.map((question) => (
          <div key={question.id} className="space-y-3 rounded-md border p-3">
            <p className="break-words whitespace-pre-line">{question.body}</p>
            <p className="text-xs text-muted-foreground">
              Asked by {question.by ?? "someone who left"}, {formatDateTime(question.at, timezone)}
            </p>
            <ul className="space-y-3 border-l-2 pl-3">
              {question.answers.map((answer) => (
                <li key={answer.id} className="space-y-1">
                  <p className="break-words whitespace-pre-line">{answer.body}</p>
                  <p className="text-xs text-muted-foreground">
                    {answer.by ?? "Someone who left"}, {formatDateTime(answer.at, timezone)}
                    {answer.accepted ? ". Accepted answer" : ""}
                    {answer.folded_version ? `, added to the page in version ${answer.folded_version}` : ""}
                  </p>
                  {page.can_publish && (
                    <div className="flex flex-wrap gap-2">
                      {!answer.accepted && <PageButton id={page.id} action="accept" answer={answer.id} label="Accept answer" done="Answer accepted" />}
                      {!answer.folded_version && (
                        <Button asChild variant="outline">
                          <Link href={`/knowledge/${page.id}/edit?answer=${answer.id}`}>Add to the page</Link>
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <QuestionForm pageId={page.id} questionId={question.id} />
          </div>
        ))}
        <QuestionForm pageId={page.id} />
      </section>
    </article>
  );
}
