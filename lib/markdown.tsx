import type { ReactNode } from "react";

/**
 * A small Markdown renderer that builds React elements, so there is no HTML in the output to escape: anything that
 * looks like HTML stays text. It covers headings, paragraphs, lists, quotes, code, tables, rules, links and images.
 *
 * Links work only for http(s), mailto, paths on this site and #headings; anything else, such as javascript:, stays
 * text. Images work only from the private bucket ("knowledge:<path>"), shown through the signed links passed in.
 */
type Options = {
  /** Signed links for "knowledge:<path>" images. */
  images?: Record<string, string>;
  /** Paths on this site open in the same tab, as in the guide. Pages written by people open everything in a new tab. */
  sameTab?: boolean;
};

export function slug(text: string) {
  return text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Where a link may go, or null. */
export function safeHref(href: string) {
  const value = href.trim();
  if (/^https?:\/\/[^\s/]/i.test(value) || /^mailto:[^\s]+@/i.test(value)) return value;
  if (/^\/(?![/\\])/.test(value) || /^#[A-Za-z0-9-]+$/.test(value)) return value;
  return null;
}

const inlinePatterns = [
  ["code", /`([^`]+)`/],
  ["image", /!\[([^\]]*)\]\(([^)\s]+)\)/],
  ["link", /\[([^\]]+)\]\(([^)\s]+)\)/],
  ["strong", /\*\*(.+?)\*\*/],
  ["strong", /__(.+?)__/],
  ["em", /\*([^*\s][^*]*)\*/],
  ["em", /(?<![A-Za-z0-9])_([^_\s][^_]*)_(?![A-Za-z0-9])/],
] as const;

function inline(text: string, options: Options, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest) {
    let best: { kind: (typeof inlinePatterns)[number][0]; match: RegExpExecArray } | null = null;
    for (const [kind, pattern] of inlinePatterns) {
      const match = pattern.exec(rest);
      if (match && (!best || match.index < best.match.index)) best = { kind, match };
    }
    if (!best) {
      out.push(rest);
      break;
    }
    const { kind, match } = best;
    if (match.index > 0) out.push(rest.slice(0, match.index));
    const k = `${key}-${index++}`;
    if (kind === "code") out.push(<code key={k}>{match[1]}</code>);
    else if (kind === "strong") out.push(<strong key={k}>{inline(match[1], options, k)}</strong>);
    else if (kind === "em") out.push(<em key={k}>{inline(match[1], options, k)}</em>);
    else if (kind === "image") {
      const source = match[2].startsWith("knowledge:") ? options.images?.[match[2].slice("knowledge:".length)] : undefined;
      // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
      out.push(source ? <img key={k} src={source} alt={match[1]} loading="lazy" className="my-2 max-w-full rounded-md border" /> : <span key={k} className="text-muted-foreground">[Image: {match[1] || "no description"}]</span>);
    } else {
      const href = safeHref(match[2]);
      const local = href?.startsWith("/") || href?.startsWith("#");
      out.push(
        href ? (
          <a key={k} className="link" href={href} {...(href.startsWith("#") || (local && options.sameTab) ? {} : { target: "_blank", rel: "noreferrer" })}>
            {inline(match[1], options, k)}
          </a>
        ) : (
          <span key={k}>{inline(match[1], options, k)}</span>
        ),
      );
    }
    rest = rest.slice(match.index + match[0].length);
  }
  return out;
}

const listItem = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const tableRow = /^\s*\|.*\|\s*$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

function blocks(lines: string[], options: Options, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    const k = `${key}-${at}`;
    if (!line.trim()) {
      at += 1;
      continue;
    }
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      const code: string[] = [];
      at += 1;
      while (at < lines.length && !lines[at].trim().startsWith(fence[1])) code.push(lines[at++]);
      at += 1;
      out.push(
        <pre key={k} className="overflow-x-auto rounded-md border bg-card p-3 text-xs">
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*?)\s*#*$/);
    if (heading) {
      const Tag = (["h2", "h3", "h4", "h5"] as const)[heading[1].length - 1];
      out.push(
        <Tag key={k} id={slug(heading[2])} className="scroll-mt-4 font-medium">
          {inline(heading[2], options, k)}
        </Tag>,
      );
      at += 1;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={k} />);
      at += 1;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (at < lines.length && /^\s*>/.test(lines[at])) quoted.push(lines[at++].replace(/^\s*>\s?/, ""));
      out.push(
        <blockquote key={k} className="border-l-2 pl-3 text-muted-foreground">
          {blocks(quoted, options, k)}
        </blockquote>,
      );
      continue;
    }
    if (tableRow.test(line) && at + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[at + 1])) {
      const head = cells(line);
      at += 2;
      const body: string[][] = [];
      while (at < lines.length && tableRow.test(lines[at])) body.push(cells(lines[at++]));
      out.push(
        <div key={k} className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                {head.map((cell, index) => (
                  <th key={index} scope="col" className="border-b p-2 font-medium">
                    {inline(cell, options, `${k}-h${index}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {head.map((_, index) => (
                    <td key={index} className="border-b p-2 align-top">
                      {inline(row[index] ?? "", options, `${k}-${rowIndex}-${index}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const item = line.match(listItem);
    if (item) {
      const indent = item[1].length;
      const ordered = /\d/.test(item[2]);
      const items: string[][] = [];
      while (at < lines.length) {
        const next = lines[at].match(listItem);
        if (next && next[1].length === indent && /\d/.test(next[2]) === ordered) {
          items.push([next[3]]);
        } else if (lines[at].trim() && (lines[at].match(/^\s*/)![0].length > indent) && items.length) {
          items[items.length - 1].push(lines[at].slice(indent + 2));
        } else if (!lines[at].trim() && lines[at + 1]?.match(/^\s*/)![0].length > indent && items.length) {
          items[items.length - 1].push("");
        } else break;
        at += 1;
      }
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={k} className={`${ordered ? "list-decimal" : "list-disc"} space-y-1 pl-6`}>
          {items.map(([first, ...more], index) => (
            <li key={index}>
              {inline(first, options, `${k}-${index}`)}
              {more.length > 0 && blocks(more, options, `${k}-${index}`)}
            </li>
          ))}
        </List>,
      );
      continue;
    }
    const paragraph: string[] = [];
    while (
      at < lines.length &&
      lines[at].trim() &&
      !/^(#{1,4})\s|^\s*(```|~~~)|^\s*>/.test(lines[at]) &&
      !(paragraph.length && listItem.test(lines[at]))
    ) {
      paragraph.push(lines[at++].trim());
    }
    out.push(<p key={k}>{inline(paragraph.join(" "), options, k)}</p>);
  }
  return out;
}

export function Markdown({ source, images, sameTab }: { source: string } & Options) {
  return <div className="markdown space-y-3 break-words">{blocks(source.replace(/\r\n?/g, "\n").split("\n"), { images, sameTab }, "b")}</div>;
}

/** The private images a page uses, to sign before showing it. */
export function markdownImages(source: string) {
  return [...source.matchAll(/!\[[^\]]*\]\(knowledge:([^)\s]+)\)/g)].map((match) => match[1]);
}

/** The headings of a Markdown text, with their anchors. */
export function markdownHeadings(source: string) {
  let fenced = false;
  return source.split("\n").flatMap((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && line.match(/^(#{1,4})\s+(.*?)\s*#*$/);
    return heading ? [{ level: heading[1].length, text: heading[2], id: slug(heading[2]) }] : [];
  });
}
