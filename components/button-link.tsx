import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonClass, type ButtonVariant } from "./button-styles";

export function ButtonLink({ variant = "secondary", ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={`inline-flex items-center ${buttonClass(variant)}`} {...props} />;
}
