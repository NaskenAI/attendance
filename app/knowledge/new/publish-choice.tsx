"use client";

import { useState } from "react";
import { SelectField } from "@/components/field";
import { writePage } from "../actions";
import { Editor } from "../editor";

/** People who publish somewhere choose whether this one goes out now. The database checks they may publish there. */
export function PublishChoice({ sections, scopes }: { sections: { id: string; title: string }[]; scopes: { value: string; label: string }[] }) {
  const [publish, setPublish] = useState("now");
  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <SelectField help="Publish it for everyone now, or keep it as a draft only you can see."
          id="knowledge-publish"
          label="When it's saved"
          options={[
            { value: "now", label: "Publish it now" },
            { value: "draft", label: "Keep it as a draft" },
          ]}
          value={publish}
          onValueChange={setPublish}
        />
      </div>
      <Editor
        key={publish}
        action={writePage.bind(null, publish === "now")}
        initial={{ title: "", body: "" }}
        sections={sections}
        scopes={scopes}
        askNote={publish !== "now"}
        imageScope={null}
        button={publish === "now" ? "Publish page" : "Save draft"}
      />
    </div>
  );
}
