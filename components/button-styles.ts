export const buttonVariants = {
  primary: "bg-accent text-on-accent border-transparent",
  secondary: "bg-surface text-text border-line",
  danger: "bg-surface text-danger border-danger",
};

export type ButtonVariant = keyof typeof buttonVariants;

/** "small" is for a button inside a table row. */
export type ButtonSize = "small";

export function buttonClass(variant: ButtonVariant, size?: ButtonSize) {
  const space = size === "small" ? "min-h-9 px-3 text-sm pointer-coarse:min-h-11" : "min-h-11 px-4 py-2";
  return `${space} cursor-pointer rounded-lg border font-medium disabled:cursor-wait disabled:opacity-60 ${buttonVariants[variant]}`;
}
