import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "ui" ? [] : sources(full);
    return name.endsWith(".tsx") ? [full] : [];
  });
}
const files = [...sources(path.join(root, "app")), ...sources(path.join(root, "components"))].map((file) => ({
  file: path.relative(root, file),
  text: readFileSync(file, "utf8"),
}));

/** Each JSX tag with this name, from "<Name" to the end of its opening tag. */
function tags(text: string, name: string) {
  const found: string[] = [];
  const start = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (const match of text.matchAll(start)) {
    // A type parameter such as <Field extends string> is not a tag.
    if (/^\s+extends\b/.test(text.slice(match.index + name.length + 1))) continue;
    // Nor is a type argument such as FormState<Field>.
    if (/\w/.test(text[match.index - 1] ?? "")) continue;
    let depth = 0;
    let index = match.index + name.length + 1;
    for (; index < text.length; index++) {
      const char = text[index];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (char === ">" && depth === 0) break;
    }
    found.push(text.slice(match.index, index + 1));
  }
  return found;
}

describe("every form field has a label and a help hint", () => {
  const wrappers = ["Field", "SelectField", "CheckboxField", "FieldFrame", "FieldLegend"];

  it("finds the fields", () => {
    const count = files.reduce((total, { text }) => total + wrappers.reduce((sum, name) => sum + tags(text, name).length, 0), 0);
    expect(count).toBeGreaterThan(140);
  });

  it("gives each shared field a label and a one-line hint", () => {
    for (const { file, text } of files) {
      if (file === "components/field.tsx") continue;
      for (const name of wrappers) {
        for (const tag of tags(text, name)) {
          // A field built from a list gets its label and hint from the list, which the type checker holds to the same rule.
          if (/\{\.\.\.\w+\}/.test(tag)) continue;
          expect(tag, `${file}: ${tag.slice(0, 80)}`).toMatch(/\blabel=/);
          expect(tag, `${file}: ${tag.slice(0, 80)} has no help`).toMatch(/\bhelp=/);
          const words = tag.match(/\bhelp="([^"]*)"/)?.[1];
          if (words) {
            expect(words.length, `${file}: the hint "${words}" is long`).toBeLessThanOrEqual(140);
            expect(words, `${file}: the hint "${words}" should be a sentence`).toMatch(/^[A-Z].*[.?]$/);
          }
        }
      }
    }
  });

  it("ties every control that isn't a shared field to a hint", () => {
    // Inputs, boxes and choices written out by hand: each points at a hint whose id ends in -help.
    const controls = ["Input", "Textarea", "Checkbox", "RadioGroup", "input", "textarea", "select"];
    for (const { file, text } of files) {
      if (file === "components/field.tsx") continue;
      for (const name of controls) {
        for (const tag of tags(text, name)) {
          if (/type="hidden"/.test(tag)) continue;
          expect(tag, `${file}: ${tag.slice(0, 100)} has no hint`).toMatch(/aria-describedby=[^>]*-help/);
        }
      }
    }
  });

  it("keeps placeholders to examples, never instructions, in text boxes", () => {
    for (const { file, text } of files) {
      for (const tag of [...tags(text, "Field"), ...tags(text, "Input"), ...tags(text, "Textarea")]) {
        const placeholder = tag.match(/placeholder="([^"]*)"/)?.[1];
        if (placeholder) expect(placeholder, `${file}: placeholder "${placeholder}"`).not.toMatch(/^(Enter|Type|Choose|Write|Add|Select|Search|Find)\b/i);
      }
    }
  });
});

describe("the help component", () => {
  const source = readFileSync(path.join(root, "components", "help-tip.tsx"), "utf8");
  const field = readFileSync(path.join(root, "components", "field.tsx"), "utf8");

  it("is a real button named after its field, closed with Escape, and opened by a tap", () => {
    expect(source).toMatch(/<button[\s\S]*type="button"[\s\S]*<span className="sr-only">Help for \{label\}<\/span>/);
    expect(source).toMatch(/event\.key === "Escape"/);
    expect(source).toMatch(/pointerType !== "mouse"/);
    expect(source).toMatch(/role="tooltip"/);
  });

  it("is linked to its field with aria-describedby", () => {
    expect(field).toMatch(/\[`\$\{id\}-help`, hint && `\$\{id\}-hint`, error && `\$\{id\}-error`\]/);
    expect(field).toMatch(/<HelpTip id=\{`\$\{id\}-help`\}/);
  });
});
