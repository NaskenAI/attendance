import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageColours } from "@/lib/theme";

const css = readFileSync("app/globals.css", "utf8");
const tokens = new Map(
  [...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\);/g)].map(([, name, light, dark]) => [name, { light, dark }]),
);

type Rgb = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

function luminance(colour: Rgb) {
  const [r, g, b] = colour.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG AA: 4.5:1 for text, 3:1 for marks, dots and the edges of fields. */
const pairs: Record<string, [string, string][]> = {
  4.5: [
    ["text", "page"],
    ["text", "surface"],
    ["text-muted", "page"],
    ["text-muted", "surface"],
    ["brand", "page"],
    ["brand", "surface"],
    ["danger", "page"],
    ["danger", "surface"],
    ["warn", "page"],
    ["warn", "surface"],
    ["on-brand", "brand"],
    ["on-brand", "danger"],
    ["page", "text"],
    ["google-text", "google"],
  ],
  3: [
    ["field", "surface"],
    ["status-neutral", "surface"],
    ["brand", "line"],
    ["google-line", "google"],
  ],
};

describe.each(["light", "dark"] as const)("colours in %s", (mode) => {
  const colour = (name: string) => parse(tokens.get(name)![mode]);

  for (const [minimum, list] of Object.entries(pairs)) {
    it.each(list)(`%s on %s is at least ${minimum}:1`, (front, back) => {
      expect(contrast(colour(front), colour(back))).toBeGreaterThanOrEqual(Number(minimum));
    });
  }

  it.each(["brand", "danger"])("a hovered %s button still has readable text", (name) => {
    const hovered = colour(name).map((value, index) => value * 0.9 + colour("text")[index] * 0.1) as Rgb;
    expect(contrast(colour("on-brand"), hovered)).toBeGreaterThanOrEqual(4.5);
  });

  it("gives the browser's own bars the page colour", () => {
    expect(pageColours[mode]).toBe(tokens.get("page")![mode]);
  });
});
