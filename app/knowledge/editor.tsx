"use client";

import { useActionState, useRef, useState } from "react";
import { SubmitButton } from "@/components/button";
import { Field, FieldFrame, FormMessage, SelectField } from "@/components/field";
import { Button } from "@/components/ui/button";
import { imageProblem } from "@/lib/image-check";
import { Markdown } from "@/lib/markdown";
import { imageUpload } from "./actions";

type State = { values?: Record<string, string>; errors?: Record<string, string[] | undefined>; message?: string; saved?: string };

type Props = {
  action: (previous: State, formData: FormData) => Promise<State>;
  initial: { title: string; body: string; note?: string; section_id?: string; project_id?: string };
  /** For a new page: where it goes. */
  sections?: { id: string; title: string }[];
  scopes?: { value: string; label: string }[];
  /** An edit that publishes at once asks whether the rules changed. */
  askChange?: boolean;
  /** A suggestion or draft says what changed, for the reviewer. */
  askNote?: boolean;
  /** Where images go: "" for company pages, or the project. */
  imageScope: string | null;
  button: string;
};

/** Writing a page in Markdown, with a preview. Images upload straight to the private bucket. */
export function Editor({ action, initial, sections, scopes, askChange, askNote, imageScope, button }: Props) {
  const [state, dispatch] = useActionState<State, FormData>(action, {});
  const values: Record<string, string | undefined> = { ...initial, ...state.values };
  const [text, setText] = useState(values.body ?? "");
  const [preview, setPreview] = useState(false);
  const [scope, setScope] = useState(values.project_id ?? "");
  const [imageError, setImageError] = useState<string>();
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const errors = state.errors ?? {};

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    const problem = imageProblem(file, new Uint8Array(await file.slice(0, 8).arrayBuffer()));
    if (problem) return setImageError(problem);
    setImageError(undefined);
    setAdding(true);
    const target = await imageUpload(scopes ? scope || null : imageScope, file.type as "image/png" | "image/jpeg");
    const upload = new FormData();
    upload.append("cacheControl", "3600");
    upload.append("", file);
    const stored = "url" in target && (await fetch(target.url, { method: "PUT", body: upload, headers: { "x-upsert": "false" } }).catch(() => null));
    setAdding(false);
    if (!stored || !stored.ok || !("path" in target)) return setImageError("The image couldn't be added. Try again.");
    const at = box.current?.selectionStart ?? text.length;
    const name = file.name.replace(/\.[^.]+$/, "").replace(/[[\]()]/g, "");
    setText(`${text.slice(0, at)}\n![${name}](knowledge:${target.path})\n${text.slice(at)}`);
  };

  return (
    <form action={dispatch} className="max-w-3xl space-y-4" noValidate>
      {scopes && (
        <SelectField help="The whole company, or the people of one project." id="knowledge-scope" name="project_id" label="Who it's for" options={scopes} value={scope} onValueChange={setScope} error={errors.project_id?.[0]} />
      )}
      {sections && (
        <SelectField help="Where the page is listed on Knowledge."
          id="knowledge-section"
          name="section_id"
          label="Section"
          placeholder="Choose a section"
          options={sections.map(({ id, title }) => ({ value: id, label: title }))}
          defaultValue={values.section_id}
          error={errors.section_id?.[0]}
        />
      )}
      <Field help="A short title people will search for." name="title" id="knowledge-title" label="Title" maxLength={150} defaultValue={values.title} error={errors.title?.[0]} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Text view">
        <Button type="button" variant={preview ? "outline" : "default"} aria-pressed={!preview} onClick={() => setPreview(false)}>
          Write
        </Button>
        <Button type="button" variant={preview ? "default" : "outline"} aria-pressed={preview} onClick={() => setPreview(true)}>
          Preview
        </Button>
      </div>
      <input type="hidden" name="body" value={text} />
      {preview ? (
        <div className="min-h-40 rounded-md border p-3">
          <Markdown source={text} />
          <p className="mt-3 text-xs text-muted-foreground">Images show once the page is saved.</p>
        </div>
      ) : (
        <FieldFrame help="What people read on the page. Press Preview to see how it looks." id="knowledge-body" label="Text" hint="Markdown: # for headings, **bold**, - for lists, [words](https://…) for links, ``` for code." error={errors.body?.[0]}>
          <textarea
            ref={box}
            id="knowledge-body"
            aria-describedby="knowledge-body-help knowledge-body-hint"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={18}
            maxLength={100000}
            className="w-full rounded-md border bg-background p-3 font-mono text-sm"
          />
        </FieldFrame>
      )}
      <FieldFrame help="The image goes into the text where your cursor is." id="knowledge-image" label="Add an image (optional)" hint="PNG or JPEG, up to 5 MB. Only people who can read this page see it." error={imageError}>
        <input
          id="knowledge-image"
          aria-describedby="knowledge-image-help knowledge-image-hint"
          type="file"
          accept="image/png,image/jpeg"
          disabled={adding}
          onChange={(event) => {
            addImage(event.target.files?.[0]);
            event.target.value = "";
          }}
          className="block w-full text-sm file:mr-3 file:min-h-9 file:rounded-md file:border file:bg-card file:px-3"
        />
      </FieldFrame>
      {askChange && (
        <SelectField hint="If you choose Changed the rules, everyone who confirmed this page has to read it and confirm again." help="Small fix keeps who has read it; Changed the rules asks everyone to read it again."
          id="knowledge-change"
          name="change"
          label="What kind of change is this?"
          placeholder="Choose one"
          options={[
            { value: "small_fix", label: "Small fix: people who confirmed stay confirmed" },
            { value: "rules_changed", label: "Changed the rules: everyone confirms again" },
          ]}
          defaultValue={values.change}
          error={errors.change?.[0]}
        />
      )}
      {(askNote || askChange) && (
        <Field help={askChange ? "A line in the page's history on what changed." : "Tell the reviewer what you changed and why."} name="note" id="knowledge-note" label={askChange ? "What changed (optional)" : "Note for the reviewer (optional)"} maxLength={500} defaultValue={values.note} error={errors.note?.[0]} />
      )}
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…" disabled={adding}>
        {button}
      </SubmitButton>
    </form>
  );
}
