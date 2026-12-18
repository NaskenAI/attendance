import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, markdownHeadings, markdownImages, safeHref } from "@/lib/markdown";
import { lineDiff } from "@/lib/text-diff";

const html = (source: string, options: { images?: Record<string, string>; sameTab?: boolean } = {}) =>
  renderToStaticMarkup(createElement(Markdown, { source, ...options }));

describe("Markdown", () => {
  it("formats the usual things", () => {
    const out = html("# Rules\n\nAsk **a week** ahead, *politely*, with `code`.\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n```\nnpm test\n```\n\n| Item | Use |\n| --- | --- |\n| Work | Asks |");
    expect(out).toContain('<h2 id="rules" class="scroll-mt-4 font-medium">Rules</h2>');
    expect(out).toContain("<strong>a week</strong>");
    expect(out).toContain("<em>politely</em>");
    expect(out).toContain("<code>code</code>");
    expect(out).toMatch(/<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>/);
    expect(out).toMatch(/<ol[^>]*><li>first<\/li><li>second<\/li><\/ol>/);
    expect(out).toMatch(/<blockquote[^>]*><p>quoted<\/p><\/blockquote>/);
    expect(out).toMatch(/<pre[^>]*><code>npm test<\/code><\/pre>/);
    expect(out).toMatch(/<th scope="col"[^>]*>Item<\/th>/);
    expect(out).toMatch(/<td[^>]*>Asks<\/td>/);
  });

  it("shows raw HTML as text", () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n**<b>bold</b>**');
    expect(out).not.toMatch(/<script|<img|<b>/);
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("keeps javascript: and other unsafe links as plain text", () => {
    for (const href of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,<b>x</b>", "vbscript:x", "//evil.example", "/\\evil.example"]) {
      const out = html(`[click](${href})`);
      expect(out, href).not.toContain("href=");
      expect(out).toContain("click");
    }
    expect(safeHref(" javascript:alert(1)")).toBeNull();
  });

  it("opens links in a new tab without a referrer, except headings, and site paths in the guide", () => {
    expect(html("[site](https://example.com/a)")).toContain('<a class="link" href="https://example.com/a" target="_blank" rel="noreferrer">site</a>');
    expect(html("[page](/my/attendance)")).toContain('target="_blank" rel="noreferrer"');
    expect(html("[page](/my/attendance)", { sameTab: true })).toContain('<a class="link" href="/my/attendance">page</a>');
    expect(html("[below](#rules)")).toContain('<a class="link" href="#rules">below</a>');
  });

  it("shows only private images, through the signed links given", () => {
    const signed = "https://storage.example/signed?token=abc";
    expect(html("![Board](knowledge:company/u/1.png)", { images: { "company/u/1.png": signed } })).toContain(`src="${signed}" alt="Board"`);
    expect(html("![Tracker](https://evil.example/pixel.png)")).not.toContain("<img");
    expect(html("![Tracker](https://evil.example/pixel.png)")).toContain("[Image: Tracker]");
    expect(markdownImages("a ![x](knowledge:p/1.png) b ![y](https://e/x.png)")).toEqual(["p/1.png"]);
  });

  it("lists headings with their anchors, but not inside code", () => {
    expect(markdownHeadings("# Getting started\n```\n# not a heading\n```\n## Clock in and out")).toEqual([
      { level: 1, text: "Getting started", id: "getting-started" },
      { level: 2, text: "Clock in and out", id: "clock-in-and-out" },
    ]);
  });
});

describe("comparing versions", () => {
  it("marks added and removed lines", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "added", text: "B" },
      { kind: "removed", text: "b" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
    expect(lineDiff("same", "same")).toEqual([{ kind: "same", text: "same" }]);
  });
});

describe("images in pages", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  it("are PNG or JPEG up to 5 MB, and really that type", async () => {
    const { imageProblem, imageLimit } = await import("@/lib/image-check");
    expect(imageProblem({ type: "image/png", size: imageLimit }, png)).toBeNull();
    expect(imageProblem({ type: "image/png", size: imageLimit + 1 }, png)).toBe("Choose an image of 5 MB or less");
    expect(imageProblem({ type: "image/gif", size: 10 }, png)).toBe("Choose a PNG or JPEG image");
    expect(imageProblem({ type: "image/jpeg", size: 10 }, png)).toBe("This file isn't a PNG or JPEG image");
  });
});
