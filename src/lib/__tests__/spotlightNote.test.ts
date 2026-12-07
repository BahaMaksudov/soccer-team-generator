import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { NOTE_INITIAL, canSaveNote, isDirty, noteEdited, noteFromServer, saveRemovesMessage, type NoteState } from "@/lib/spotlightNote";

const MAX = 200;
const loaded = (saved: string): NoteState => noteFromServer(NOTE_INITIAL, saved);

describe("Spotlight message box — saved text vs draft (regression for the 4ba7873 empty-box bug)", () => {
  it("1. an existing saved message loads into the box", () => {
    expect(loaded("Bring the match ball ⚽")).toEqual({ saved: "Bring the match ball ⚽", draft: "Bring the match ball ⚽" });
  });
  it("2. no saved message → an empty box, nothing to save", () => {
    expect(noteFromServer(NOTE_INITIAL, null)).toEqual({ saved: "", draft: "" });
    expect(canSaveNote(noteFromServer(NOTE_INITIAL, null), MAX)).toBe(false);
  });
  it("3. Save is disabled while the first read is loading (even if something was typed)", () => {
    expect(canSaveNote(NOTE_INITIAL, MAX)).toBe(false);
    expect(canSaveNote(noteEdited(NOTE_INITIAL, "typed early"), MAX)).toBe(false);
    expect(isDirty(NOTE_INITIAL)).toBe(false);
  });
  it("4. Save is disabled when the text is unchanged", () => {
    expect(canSaveNote(loaded("Bring cones"), MAX)).toBe(false);
    expect(canSaveNote(noteEdited(loaded("Bring cones"), "Bring cones"), MAX)).toBe(false);
  });
  it("5. editing enables Save; after a successful save the box shows the stored (normalized) text", () => {
    const edited = noteEdited(loaded("Bring cones"), "  Bring the pump  ");
    expect(canSaveNote(edited, MAX)).toBe(true);
    const afterSave = noteFromServer(edited, "Bring the pump", { afterSave: true });
    expect(afterSave).toEqual({ saved: "Bring the pump", draft: "Bring the pump" });
    expect(canSaveNote(afterSave, MAX)).toBe(false);
  });
  it("6. a refresh after saving shows the saved message", () => {
    const afterSave = noteFromServer(noteEdited(loaded("a"), "b"), "b", { afterSave: true });
    expect(noteFromServer(afterSave, "b")).toEqual({ saved: "b", draft: "b" });
  });
  it("7. clearing a stored message needs confirmation; clearing nothing does not", () => {
    expect(saveRemovesMessage(noteEdited(loaded("Bring cones"), ""))).toBe(true);
    expect(saveRemovesMessage(noteEdited(loaded("Bring cones"), "   "))).toBe(true);
    expect(saveRemovesMessage(noteEdited(loaded(""), ""))).toBe(false);
    expect(saveRemovesMessage(noteEdited(loaded("Bring cones"), "Bring"))).toBe(false);
    expect(canSaveNote(noteEdited(loaded("Bring cones"), ""), MAX)).toBe(true); // removal stays possible
  });
  it("9. a failed save keeps the draft (a read that carries the old saved text never replaces an unsaved edit)", () => {
    const edited = noteEdited(loaded("Old"), "New draft");
    expect(noteFromServer(edited, "Old")).toEqual({ saved: "Old", draft: "New draft" });
    expect(canSaveNote(noteFromServer(edited, "Old"), MAX)).toBe(true); // retry possible
  });
  it("11. the decision uses only the state it is given (deferred React updates can't compare against an overwritten value)", () => {
    // The bug: the box was compared with a ref that had ALREADY been set to the new saved text.
    // noteFromServer is pure, so applying it later (as React does) gives the same answer.
    const apply = (prev: NoteState) => noteFromServer(prev, "Bring the match ball ⚽");
    expect(apply(NOTE_INITIAL).draft).toBe("Bring the match ball ⚽");
    expect(apply(apply(NOTE_INITIAL)).draft).toBe("Bring the match ball ⚽"); // repeated reads are stable
  });
  it("12. a background refresh while editing keeps the edit — even if the stored text changed meanwhile", () => {
    const editing = noteEdited(loaded("A"), "My edit");
    expect(noteFromServer(editing, "A")).toEqual({ saved: "A", draft: "My edit" });
    expect(noteFromServer(editing, "Changed elsewhere")).toEqual({ saved: "Changed elsewhere", draft: "My edit" });
  });
  it("the 200-character limit (code points) is kept", () => {
    expect(canSaveNote(noteEdited(loaded(""), "x".repeat(200)), MAX)).toBe(true);
    expect(canSaveNote(noteEdited(loaded(""), "x".repeat(201)), MAX)).toBe(false);
    expect(canSaveNote(noteEdited(loaded(""), "⚽".repeat(200)), MAX)).toBe(true); // emoji = 1 character each
  });
});

describe("Spotlight card wiring", () => {
  const card = fs.readFileSync("src/app/admin/o/[organizationSlug]/g/[groupSlug]/matches/[matchId]/SpotlightCard.tsx", "utf8");
  const workspace = fs.readFileSync("src/app/admin/o/[organizationSlug]/g/[groupSlug]/matches/[matchId]/MatchWorkspace.tsx", "utf8");
  it("server reads go through noteFromServer inside the state update (no ref comparison)", () => {
    expect(card).toContain("setNoteState((prev) => noteFromServer(prev, v.pick?.note, opts));");
    expect(card).not.toMatch(/savedNoteRef/);
    expect(card).toContain('apply(d, { afterSave: method === "PATCH" });');
  });
  it("Save: only a loaded, changed draft; removal asks first; the preview shows the STORED text only", () => {
    expect(card).toContain("disabled={busy || confirmRemove || !canSaveNote(noteState, NOTE_MAX)}");
    expect(card).toContain("if (saveRemovesMessage(noteState) && !confirmedRemoval) {");
    expect(card).toMatch(/const preview = pick \? \[[^\]]*savedNote\.trim\(\)/);
    expect(card).toContain("disabled={noteState.saved === null}");
  });
  it("10. another Match never shows or saves this Match's text: keyed by Match and reset when the Match changes", () => {
    expect(workspace).toContain("<SpotlightCard key={m.id} ");
    expect(card).toMatch(/useEffect\(\(\) => \{\s*readSeq\.current \+= 1;\s*setView\(null\);\s*setNoteState\(NOTE_INITIAL\);/);
  });
});
