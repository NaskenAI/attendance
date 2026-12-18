"use client";

import { useRouter } from "next/navigation";
import { SelectField } from "@/components/field";

export function CompareChoice({ id, versions, a, b }: { id: string; versions: number; a: number; b: number }) {
  const router = useRouter();
  const options = Array.from({ length: versions }, (_, index) => ({ value: String(index + 1), label: `Version ${index + 1}` }));
  const show = (next: { a: number; b: number }) => router.push(`/knowledge/${id}/history?a=${next.a}&b=${next.b}`, { scroll: false });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-40">
        <SelectField help="The older version to compare." id="compare-a" label="Compare" options={options} value={String(a)} onValueChange={(value) => show({ a: Number(value), b })} />
      </div>
      <div className="w-40">
        <SelectField help="The newer version to compare it with." id="compare-b" label="With" options={options} value={String(b)} onValueChange={(value) => show({ a, b: Number(value) })} />
      </div>
    </div>
  );
}
