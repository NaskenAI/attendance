"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { IconTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";

type Props = Omit<ComponentProps<typeof Button>, "children" | "size"> & { icon: LucideIcon; label: string; /** A one-sentence tip; the name when left out. */ tip?: string };

/** A small button with only an icon. Its tip shows on hover, focus or a long press, and its name is read out. */
export function IconButton({ icon: Icon, label, tip, ...props }: Props) {
  return (
    <IconTip text={tip ?? label}>
      <Button variant="ghost" size="icon" aria-label={label} {...props}>
        <Icon />
      </Button>
    </IconTip>
  );
}
