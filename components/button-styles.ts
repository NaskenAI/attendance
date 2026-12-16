export const buttonVariants = {
  primary: "bg-accent text-on-accent border-transparent",
  secondary: "bg-surface text-text border-line",
  danger: "bg-surface text-danger border-danger",
};

export type ButtonVariant = keyof typeof buttonVariants;

export function buttonClass(variant: ButtonVariant) {
  return `min-h-11 cursor-pointer rounded-lg border px-4 py-2 font-medium disabled:cursor-wait disabled:opacity-60 ${buttonVariants[variant]}`;
}
