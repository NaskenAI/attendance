"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";

export function KnowledgeSearch({ initial }: { initial?: string }) {
  const router = useRouter();
  const [term, setTerm] = useState(initial ?? "");
  return (
    <form
      role="search"
      className="flex max-w-xl items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        router.push(term.trim() ? `/knowledge?q=${encodeURIComponent(term.trim())}` : "/knowledge");
      }}
    >
      <div className="flex-1">
        <Field help="Find pages by words in their title or text." name="q" id="knowledge-search" label="Search titles and text" type="search" maxLength={100} value={term} onChange={(event) => setTerm(event.target.value)} />
      </div>
      <Button type="submit" variant="outline">
        <Search aria-hidden="true" />
        Search
      </Button>
    </form>
  );
}
