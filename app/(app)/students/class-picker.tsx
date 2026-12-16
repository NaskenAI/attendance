"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { controlClass } from "@/components/field";

export function ClassPicker({ classes, selected }: { classes: { id: string; name: string }[]; selected?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="max-w-xl">
      <label htmlFor="class" className="font-medium">
        Class
      </label>
      <select
        id="class"
        value={selected ?? ""}
        disabled={pending}
        onChange={(event) => startTransition(() => router.push(`/students?class=${event.target.value}`))}
        className={`mt-1 ${controlClass}`}
      >
        {!selected && (
          <option value="" disabled>
            Choose a class
          </option>
        )}
        {classes.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
