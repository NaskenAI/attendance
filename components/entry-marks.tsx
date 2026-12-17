type Props = { manual: boolean; edited: boolean; locked: boolean; unlocked?: boolean };

/** What sets an entry apart from one that came straight from the clock. */
export function EntryMarks({ manual, edited, locked, unlocked }: Props) {
  const marks = [manual && "added by hand", edited && "edited", locked && "locked", unlocked && "unlocked for changes"].filter(Boolean).join(", ");
  return marks ? <span className="block text-xs text-muted-foreground">{marks[0].toUpperCase() + marks.slice(1)}</span> : null;
}
