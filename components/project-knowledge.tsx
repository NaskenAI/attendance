import Link from "next/link";

/** On a project's home: where its rules and how-tos are. */
export function ProjectKnowledge({ projectId }: { projectId: string }) {
  return (
    <section aria-labelledby="project-knowledge" className="space-y-2">
      <h2 id="project-knowledge" className="text-base font-medium">
        Knowledge
      </h2>
      <p>
        <Link className="link inline-flex min-h-9 items-center pointer-coarse:min-h-11" href={`/knowledge#project-${projectId}`}>
          Knowledge for this project
        </Link>
        <span className="text-muted-foreground">: its rules, best practices and how-tos, with the company&apos;s.</span>
      </p>
    </section>
  );
}
