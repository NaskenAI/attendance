/** What a form action returns so the form can show errors and keep its values. */
export type FormState<Field extends string> = {
  saved?: string;
  message?: string;
  errors?: Partial<Record<Field, string[]>>;
  values?: Partial<Record<Field, string>>;
};

export function readFields<Field extends string>(formData: FormData, fields: readonly Field[]) {
  return Object.fromEntries(fields.map((name) => [name, String(formData.get(name) ?? "")])) as Record<Field, string>;
}
