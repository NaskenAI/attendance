import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./button-styles";

type Props = ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize };

export function ButtonLink({ variant = "secondary", size, ...props }: Props) {
  return <Link className={`inline-flex items-center ${buttonClass(variant, size)}`} {...props} />;
}
