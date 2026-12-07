/**
 * Random Player Spotlight — the organizer's message box (pure, framework-free; used by SpotlightCard).
 *
 * Two values, never confused:
 *   saved  — what the server has stored (the ONLY text the Telegram teams post uses); null while
 *            the first read for this Match is still loading;
 *   draft  — what is in the box.
 * A server read replaces the draft only when the organizer has no unsaved edit (draft === saved,
 * decided synchronously from the state as it is NOW — the 4ba7873 bug compared against a value
 * that had already been overwritten, so the box loaded empty and "Save text" could erase the
 * stored message). After a successful save the draft becomes the stored (normalized) text.
 */
export type NoteState = { saved: string | null; draft: string };

export const NOTE_INITIAL: NoteState = { saved: null, draft: "" };

/** A server read (initial load, background refresh, or another action's response). */
export function noteFromServer(state: NoteState, serverNote: string | null | undefined, opts: { afterSave?: boolean } = {}): NoteState {
  const saved = serverNote ?? "";
  if (opts.afterSave || !isDirty(state)) return { saved, draft: saved };
  return { saved, draft: state.draft }; // keep the organizer's unsaved edit
}

export function noteEdited(state: NoteState, draft: string): NoteState {
  return { ...state, draft };
}

/** An unsaved edit exists (never while the first read is still loading). */
export function isDirty(state: NoteState): boolean {
  return state.saved !== null && state.draft !== state.saved;
}

export function noteLength(text: string): number {
  return [...text].length;
}

/** Save is possible only for a loaded, changed draft within the limit. */
export function canSaveNote(state: NoteState, max: number): boolean {
  return isDirty(state) && noteLength(state.draft) <= max;
}

/** Saving would remove a stored message (an empty or blank draft) — ask first. */
export function saveRemovesMessage(state: NoteState): boolean {
  return state.saved !== null && state.saved.trim() !== "" && state.draft.trim() === "";
}
