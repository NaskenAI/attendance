import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { needHint, noHint } from "./field-hints";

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

describe("form fields have a hint exactly where the lists say", () => {
  const wrappers = ["Field", "SelectField", "CheckboxField", "FieldFrame", "FieldLegend"];
  /** Each shared field outside components/field.tsx, as "file: label", with its tag. */
  const fields = files.flatMap(({ file, text }) =>
    file === "components/field.tsx"
      ? []
      : wrappers.flatMap((name) =>
          tags(text, name)
            // A field built from a list gets its label and hint from the list, which the type checker holds to the same rule.
            .filter((tag) => !/\{\.\.\.\w+\}/.test(tag))
            .map((tag) => {
              const label = tag.match(/\blabel=(?:"([^"]*)"|\{((?:[^{}]|\{[^{}]*\})*)\})/);
              return { key: `${file}: ${label ? (label[1] ?? `{${label[2]}}`) : "-"}`, tag, file };
            }),
        ),
  );

  it("finds the fields", () => {
    expect(fields.length).toBeGreaterThan(130);
  });

  it("puts every field in exactly one list", () => {
    for (const { key } of fields) {
      const lists = [needHint.includes(key) && "needHint", noHint.includes(key) && "noHint"].filter(Boolean);
      expect(lists, `${key} must be in needHint or noHint in tests/unit/field-hints.ts`).toHaveLength(1);
    }
  });

  it("lists only fields that exist", () => {
    const keys = new Set(fields.map(({ key }) => key));
    for (const key of needHint) expect(keys.has(key), `${key} is listed but not found`).toBe(true);
    for (const key of noHint.filter((key) => !key.includes(": #"))) expect(keys.has(key), `${key} is listed but not found`).toBe(true);
  });

  it("gives each listed field a label, and a one-line hint only where it needs one", () => {
    for (const { key, tag } of fields) {
      expect(tag, key).toMatch(/\blabel=/);
      if (noHint.includes(key)) {
        expect(tag, `${key} is in noHint but has a hint`).not.toMatch(/\bhelp=/);
        continue;
      }
      expect(tag, `${key} has no help`).toMatch(/\bhelp=/);
      const words = tag.match(/\bhelp="([^"]*)"/)?.[1];
      if (words) {
        expect(words.length, `${key}: the hint "${words}" is long`).toBeLessThanOrEqual(140);
        expect(words, `${key}: the hint "${words}" should be a sentence`).toMatch(/^[A-Z].*[.?]$/);
      }
    }
  });

  it("ties every control that isn't a shared field to a hint, unless it is listed without one", () => {
    // Inputs, boxes and choices written out by hand: each points at a hint whose id ends in -help.
    const controls = ["Input", "Textarea", "Checkbox", "RadioGroup", "input", "textarea", "select"];
    for (const { file, text } of files) {
      if (file === "components/field.tsx") continue;
      for (const name of controls) {
        for (const tag of tags(text, name)) {
          if (/type="hidden"/.test(tag)) continue;
          const id = tag.match(/\bid=(?:"([^"]*)"|(\{[^}]*\}))/);
          if (id && noHint.includes(`${file}: #${id[1] ?? id[2]}`)) continue;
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
    expect(field).toMatch(/\[help && `\$\{id\}-help`, hint && `\$\{id\}-hint`, error && `\$\{id\}-error`\]/);
    expect(field).toMatch(/\{help && <HelpTip id=\{`\$\{id\}-help`\}/);
  });
});
