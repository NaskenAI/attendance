import { cn } from "cn";
import type { ComponentProps } from "react";
import { controlClass } from "./input";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(controlClass, "py-2", className)} {...props} />;
}
