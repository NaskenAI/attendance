type Props = { manual: boolean; edited: boolean };

/** What sets an entry apart from one that came straight from the clock. */
export function EntryMarks({ manual, edited }: Props) {
  const marks = [manual && "added by hand", edited && "edited"].filter(Boolean).join(", ");
  return marks ? <span className="block text-xs text-muted-foreground">{marks[0].toUpperCase() + marks.slice(1)}</span> : null;
}
