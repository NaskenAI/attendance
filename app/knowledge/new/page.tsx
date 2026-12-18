import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireMember } from "@/lib/auth";
import { getScopes } from "@/lib/knowledge-data";
import { writePage } from "../actions";
import { Editor } from "../editor";
import { PublishChoice } from "./publish-choice";

export const metadata: Metadata = { title: "New page" };

export default async function NewKnowledgePage() {
  await requireMember();
  const scopes = await getScopes();
  const options = [{ value: "", label: "Company: everyone" }, ...scopes.projects.map(({ id, name }) => ({ value: id, label: name }))];
  const publishes = scopes.publishes_company || scopes.projects.some(({ publishes: yes }) => yes);
  if (scopes.sections.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="New page" crumbs={[{ href: "/knowledge", label: "Knowledge" }]} />
        <p>
          There are no sections yet.{" "}
          {scopes.publishes_company ? (
            <Link className="link" href="/knowledge/sections">
              Add a section
            </Link>
          ) : (
            "A manager adds them first."
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title={publishes ? "New page" : "Write a draft"}
        crumbs={[{ href: "/knowledge", label: "Knowledge" }]}
        description={publishes ? "Publish it now where you can, or save a draft." : "A manager reviews your draft before anyone else sees it."}
      />
      {publishes ? (
        <PublishChoice sections={scopes.sections} scopes={options} />
      ) : (
        <Editor action={writePage.bind(null, false)} initial={{ title: "", body: "" }} sections={scopes.sections} scopes={options} askNote imageScope={null} button="Save draft" />
      )}
    </div>
  );
}
