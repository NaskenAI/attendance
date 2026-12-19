import { z } from "zod";
import type { FormState } from "@/lib/forms";

// Who can see an item. The database enforces it, so these are only the words and the form.

/** What can be shared. Each person has one usual setting for each. */
export const sharedKinds = ["time", "to_do", "event"] as const;
export type SharedKind = (typeof sharedKinds)[number];

export const sharingLevels = {
  private: "Only me",
  team: "My project team",
  people: "Chosen people",
  everyone: "Everyone at Nasken",
} as const;
export type Sharing = keyof typeof sharingLevels;

/** The words for each choice. For time, the default says plainly that it is private. */
export const levelName = (level: Sharing, time: boolean) => (time && level === "private" ? "Private (only you)" : sharingLevels[level]);

export type SharingState = FormState<"people">;
export const nobodyChosen: SharingState = { errors: { people: ["Choose between 1 and 50 people"] } };

/** Reads SharingFields. No `sharing` means that the item follows the person's usual setting. */
export function readSharing(formData: FormData) {
  const sharing = z.enum(Object.keys(sharingLevels) as [Sharing, ...Sharing[]]).safeParse(formData.get("sharing")).data;
  const chosen = sharing === "people" ? z.array(z.uuid()).max(50).safeParse(formData.getAll("people")).data : [];
  const people = chosen ?? [];
  // Only for events, and only when someone else can see them.
  const asBusy = formData.get("as_busy") === "on" && sharing !== undefined && sharing !== "private";
  return { sharing, people, asBusy, incomplete: sharing === "people" && people.length === 0 };
}
