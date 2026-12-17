/** Up to two letters for a person or a project: "Asha Rao" is "AR". */
export function initials(name: string) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const chosen = words.length > 1 ? [words.at(0), words.at(-1)] : words;
  return chosen.map((word) => Array.from(word ?? "")[0]?.toUpperCase()).join("") || "?";
}
