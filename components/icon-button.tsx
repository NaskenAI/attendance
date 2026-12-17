"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";

type Props = Omit<ComponentProps<typeof Button>, "children" | "size"> & { icon: LucideIcon; label: string };

/** A small button with only an icon. Its name shows on hover and is read out. */
export function IconButton({ icon: Icon, label, ...props }: Props) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} {...props}>
      <Icon />
    </Button>
  );
}
