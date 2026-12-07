"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dices } from "lucide-react";
import { adminTenantApiPath } from "@/lib/adminTenantApi";
import { selectUnavailableReason } from "@/lib/spotlightAvailability";
import { NOTE_INITIAL, canSaveNote, isDirty, noteEdited, noteFromServer, noteLength, saveRemovesMessage, type NoteState } from "@/lib/spotlightNote";

/**
 * Random Player Spotlight (Match workspace, OWNER/ADMIN). One explicit "Select Random Player"
 * action per Match; the server draws fairly (src/lib/spotlight.ts) and saves the result, so
 * reloads, regenerating teams, publishing and Telegram retries never pick someone else. The
 * optional text is saved with the selection and shown under the name in the Telegram teams post.
 *
 * The card's state is SERVER state, re-read whenever the workspace's attendance changes
 * (`attendanceKey`), when the page becomes visible again (iOS Safari restores tabs and
 * back/forward pages without re-running effects) and after every action — so the button never
 * stays disabled on a stale "nobody confirmed" answer. Whenever it is disabled, the reason is shown.
 *
 * The message box: the stored text (what Telegram posts) and the draft are kept apart
 * (src/lib/spotlightNote.ts). A refresh never overwrites an unsaved edit; Save is enabled only for
 * a loaded, changed draft; removing a stored message asks first; a failed save keeps the draft.
 */
type View = {
  rotation?: { communityName: string | null };
  pick: { playerId: string; playerName: string; note: string | null; cycle: number; selectedAt: string; otherRotation?: boolean; rotationName?: string | null } | null;
  stillAttending: boolean;
  confirmedCount: number;
  poolSize: number;
  progress: { cycle: number; selected: number; roster: number; complete: boolean };
};
const NOTE_MAX = 200;

export default function SpotlightCard({
  organizationSlug,
  groupSlug,
  matchId,
  attendanceKey,
  onChanged,
}: {
  organizationSlug: string;
  groupSlug: string;
  matchId: string;
  /** Changes whenever the Match's attendance (effective statuses) changes in the workspace. */
  attendanceKey?: string;
  onChanged?: () => void;
}) {
  const api = useMemo(() => adminTenantApiPath({ organizationSlug, groupSlug, path: `/matches/${encodeURIComponent(matchId)}/spotlight` }), [organizationSlug, groupSlug, matchId]);
  const [view, setView] = useState<View | null>(null);
  const [noteState, setNoteState] = useState<NoteState>(NOTE_INITIAL);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error" | "ok"; text: string } | null>(null);
  // Synchronous guards: a fast double tap fires twice before React re-renders `busy`; and only the
  // newest read may update the card (an older, slower response never overwrites a newer one).
  const inFlight = useRef(false);
  const readSeq = useRef(0);

  const apply = useCallback((v: View, opts: { afterSave?: boolean } = {}) => {
    readSeq.current += 1; // any in-flight read is now older than this state
    setView(v);
    setLoadFailed(false);
    // Decided from the state as it is when React applies it: an unsaved edit is kept, otherwise the
    // box shows the stored text (after a save: always the stored, normalized text).
    setNoteState((prev) => noteFromServer(prev, v.pick?.note, opts));
  }, []);

  // Another Match (client-side navigation can reuse this component): start from nothing, so no
  // text, selection or message from the previous Match can show or be saved here.
  useEffect(() => {
    readSeq.current += 1;
    setView(null);
    setNoteState(NOTE_INITIAL);
    setConfirmRemove(false);
    setMessage(null);
    setLoadFailed(false);
  }, [api]);

  const reload = useCallback(async () => {
    const seq = ++readSeq.current;
    try {
      const res = await fetch(api, { cache: "no-store" });
      const v = res.ok ? await res.json() : null;
      if (seq !== readSeq.current) return;
      if (v) apply(v);
      else setLoadFailed(true);
    } catch {
      if (seq === readSeq.current) setLoadFailed(true);
    }
  }, [api, apply]);

  useEffect(() => {
    reload();
  }, [reload, attendanceKey]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && reload();
    const onShow = (e: PageTransitionEvent) => e.persisted && reload();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
    };
  }, [reload]);

  async function send(method: "POST" | "PATCH", body: unknown) {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(api, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        apply(d, { afterSave: method === "PATCH" });
        onChanged?.();
        return d;
      }
      if (d?.view) apply(d.view); // keeps the draft (it is an unsaved edit)
      setMessage({ tone: d?.code === "ALL_ATTENDEES_SELECTED" ? "info" : "error", text: d?.error ?? "Something went wrong." });
      return null;
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection and try again." });
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function saveNote(confirmedRemoval = false) {
    if (!canSaveNote(noteState, NOTE_MAX)) return;
    // Clearing a stored message is allowed, but only on purpose.
    if (saveRemovesMessage(noteState) && !confirmedRemoval) {
      setConfirmRemove(true);
      return;
    }
    setConfirmRemove(false);
    const removing = noteState.draft.trim() === "";
    const d = await send("PATCH", { note: noteState.draft });
    if (d) setMessage({ tone: "ok", text: removing ? "Message removed." : "Message saved." });
  }

  const pick = view?.pick ?? null;
  const progress = view?.progress;
  const note = noteState.draft;
  const savedNote = noteState.saved ?? "";
  const dirty = isDirty(noteState);
  // The preview is what Telegram will post: the STORED text only, never the unsaved draft.
  const preview = pick ? ["\u{1F3B2} Random Player Spotlight", `Selected: ${pick.playerName}`, ...(savedNote.trim() ? [savedNote.trim()] : [])].join("\n") : null;
  const noteChars = noteLength(note);
  const unavailable = selectUnavailableReason(view, loadFailed);
  const rotationName = view?.rotation?.communityName ?? null;

  return (
    <section aria-labelledby="spotlight-title" className="mt-4 space-y-3 rounded-tbp-xl border border-border bg-background/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="spotlight-title" className="flex items-center gap-2 font-display font-extrabold">
            <Dices className="size-5 text-primary" aria-hidden="true" /> Random Player Spotlight
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            One confirmed player, chosen at random. Everyone in {rotationName ? <b>{rotationName}</b> : "the group"} gets a turn before anyone is picked again.
          </p>
        </div>
        {progress && (
          <p className="text-xs font-semibold text-muted-foreground" aria-live="polite" data-testid="spotlight-progress">
            {rotationName ? `${rotationName} rotation` : "Whole-group rotation"} · Cycle {progress.cycle} · {progress.selected} of {progress.roster} members have had a turn
            {progress.complete ? " · complete (the next pick starts a new cycle)" : ""}
          </p>
        )}
      </div>

      {!pick && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={busy || unavailable !== null}
            aria-describedby={`spotlight-availability-${matchId}`}
            onClick={() => send("POST", { action: "select" })}
          >
            {busy ? "Selecting…" : "Select Random Player"}
          </button>
          <span id={`spotlight-availability-${matchId}`} className="text-xs text-muted-foreground" data-testid="spotlight-availability">
            {unavailable ?? `${view!.poolSize} of ${view!.confirmedCount} confirmed players can be picked this time.`}
          </span>
          {loadFailed && !view && (
            <button type="button" className="text-xs font-semibold text-primary underline underline-offset-2" onClick={reload}>
              Try again
            </button>
          )}
        </div>
      )}

      {pick && (
        <div className="space-y-3">
          <p className="text-base">
            Selected: <b>{pick.playerName}</b>
          </p>
          {pick.otherRotation && (
            <p className="text-xs text-muted-foreground">
              Selected in {pick.rotationName ? `the ${pick.rotationName} rotation` : "the whole-group rotation"}
              {!pick.rotationName && rotationName ? `, before ${rotationName} had its own` : ""}. It stays this match&apos;s Spotlight and counts as a turn in that rotation only.
            </p>
          )}
          {!view?.stillAttending && (
            <div role="alert" className="space-y-2 rounded-tbp-sm border border-accent/40 bg-accent/10 px-3 py-2 text-sm">
              <p>{pick.playerName} is no longer marked as playing in this match.</p>
              <button
                type="button"
                className="inline-flex min-h-10 items-center rounded-full border border-input bg-card px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                disabled={busy}
                onClick={() => send("POST", { action: "replace" })}
              >
                Replace with another playing member
              </button>
              <p className="text-xs text-muted-foreground">
                Replacing never uses up a second turn: if {pick.playerName} was picked in the current cycle, they get their turn back.
              </p>
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor={`spotlight-note-${matchId}`} className="text-xs font-semibold">
              Message for {pick.playerName} (optional)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id={`spotlight-note-${matchId}`}
                className="h-10 min-w-0 flex-1 rounded-tbp-sm border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
                value={note}
                maxLength={NOTE_MAX * 2}
                placeholder="e.g. Bring the match ball! ⚽"
                disabled={noteState.saved === null}
                onChange={(e) => {
                  const value = e.target.value;
                  setNoteState((prev) => noteEdited(prev, value));
                  setConfirmRemove(false);
                  setMessage(null);
                }}
                aria-describedby={`spotlight-note-count-${matchId}`}
              />
              <button
                type="button"
                className="inline-flex min-h-10 items-center rounded-full border border-input bg-card px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                disabled={busy || confirmRemove || !canSaveNote(noteState, NOTE_MAX)}
                onClick={() => saveNote()}
              >
                {busy ? "Saving…" : "Save text"}
              </button>
            </div>
            <p id={`spotlight-note-count-${matchId}`} className={`text-xs ${noteChars > NOTE_MAX ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
              {noteChars}/{NOTE_MAX}
              {dirty && !confirmRemove && <span className="ml-2 font-semibold text-accent-foreground" data-testid="spotlight-note-unsaved">Not saved yet — Telegram uses the saved message below.</span>}
            </p>
            {confirmRemove && (
              <div role="alertdialog" aria-labelledby={`spotlight-remove-${matchId}`} className="space-y-2 rounded-tbp-sm border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
                <p id={`spotlight-remove-${matchId}`} className="font-semibold">Remove the message for {pick.playerName}?</p>
                <p className="text-xs text-muted-foreground">The Telegram teams post will show only the selected player.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => saveNote(true)} className="inline-flex min-h-10 items-center rounded-full bg-destructive px-4 text-sm font-semibold text-destructive-foreground hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                    Remove message
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="inline-flex min-h-10 items-center rounded-full border border-input bg-card px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                    Keep it
                  </button>
                </div>
              </div>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold">Added to the end of the Telegram teams post:</p>
            <pre className="mt-1 whitespace-pre-wrap break-words rounded-tbp-sm bg-muted px-3 py-2 font-body text-sm">{preview}</pre>
          </div>
        </div>
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-destructive" : message.tone === "ok" ? "text-primary" : "rounded-tbp-sm border border-accent/40 bg-accent/10 px-3 py-2"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
