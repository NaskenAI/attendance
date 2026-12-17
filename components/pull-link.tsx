type Props = { pull: { repo: string; number: number; title: string; url: string } };

/** A pull request's title, which opens it on GitHub, and where it is. */
export function PullLink({ pull: { repo, number, title, url } }: Props) {
  return (
    <span className="block min-w-0 break-words">
      <a href={url} target="_blank" rel="noreferrer" className="link">
        {title}
      </a>
      <span className="block text-xs text-muted-foreground">
        {repo}#{number}
      </span>
    </span>
  );
}
