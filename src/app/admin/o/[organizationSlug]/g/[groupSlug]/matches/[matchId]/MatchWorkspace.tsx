"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminTenantApiPath } from "@/lib/adminTenantApi";
import { formatLongDateOnly } from "@/lib/dateOnly";
import { formatStartTime } from "@/lib/messaging/content";
import { teamsTelegramStatus, type PublishedGeneration, type TeamsDeliveryState } from "@/lib/closeAndPostUi";
import TeamsTelegramPost, { type TeamsPostIntent } from "./TeamsTelegramPost";
import ShareMatchCard from "./ShareMatchCard";
import PersonalLinksCard from "./PersonalLinksCard";
import RsvpPreviewCard from "./RsvpPreviewCard";
import type { SportClientView } from "@/lib/sports";
import { unpublishedPreviewOnScreen, type TeamsPanelMode } from "@/lib/teamAssignment";
import { visibleRosterIds } from "@/lib/matchRosterScope";
import { adminGroupSettingsPath, canonicalAdminMatchPath } from "@/lib/matchPaths";
import PostGameSection, { type PostGameView } from "./PostGameSection";
import GameDayUpdateDialog from "./GameDayUpdateDialog";
import { MATCH_TELEGRAM_GROUP_SELECTOR_ID } from "@/lib/postGameUi";
import CanonicalGenerateSection from "../../CanonicalGenerateSection";
import SpotlightCard from "./SpotlightCard";
import { PublishedTeams } from "@/components/game-day/PublishedTeams";
import { AttendanceStatusButtons } from "@/components/game-day/AttendanceStatusButtons";
import { ArrowDown, CalendarClock, CircleCheck, Send, Shuffle, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { focusRing, LifecycleSteps, MatchMeta, PhasePill, SectionCard, StateChip } from "@/components/game-day/parts";
import { matchLifecycle, todayUtcYmd } from "@/lib/matchLifecycle";
import { cn } from "@/lib/cn";
import type { Player } from "../../CanonicalAdminWorkspace";
import { computeSelection, NO_ADJUSTMENTS, reconcileAdjustments, toggleSelection, type EffectiveStatuses, type SelectionAdjustments } from "@/lib/matchSelection";
import { runFeedback, type RunResult } from "@/lib/automationFeedback";
import Dialog from "@/components/app/Dialog";
import PlanLimitNotice, { planLimitFrom } from "@/components/billing/PlanLimitNotice";
import { closeAndPostFeedback, pollButtonView, type PollPostView } from "@/lib/telegramPublishingUi";
import { formatDeadline, localKickoff, timeZoneAbbreviation, toLocalInput } from "@/lib/deadlineFormat";

/**
 * M9-A — the organizer's Match workspace. Sections, not a wizard:
 *   Match         edit date/time/location/status (saves only)
 *   Attendance    counts, roster with effective status, organizer overrides,
 *                 open/close, explicit Telegram sync, Post poll (OWNER/ADMIN)
 *   Teams         PLAYING preselected (MAYBE visible, not selected), the
 *                 existing Generate/Balance/Apply Swap/Publish, then a
 *                 separate "Post Teams to Telegram" (OWNER/ADMIN)
 * Nothing here sends unless the organizer clicks a "Post …" button.
 *
 * UI-4 — redesigned presentation (header, progress with ONE suggested next
 * step, sectioned cards). Every request, payload and permission is unchanged.
 */

type Status = "PLAYING" | "NOT_PLAYING" | "MAYBE";
type RosterPlayer = Player & {
  attendance: { status: Status | null; source: "WEB" | "TELEGRAM" | "LINK" | "PERSONAL_LINK" | "OVERRIDE" | null; overridden: boolean; late: boolean; participantStatus: Status | null; participantSource: "WEB" | "TELEGRAM" | "LINK" | "PERSONAL_LINK" | null };
};
type MatchView = {
  match: {
    id: string;
    date: string;
    startTime: string | null;
    locationName: string | null;
    status: "SCHEDULED" | "COMPLETED" | "CANCELED";
    /** By the shared rule: closed by hand / finalized, or the deadline has passed. */
    attendanceClosed: boolean;
    /** Phase 4B — the attendance deadline (ISO), null = closed manually by an organizer. */
    attendanceDeadlineAt: string | null;
    /** Phase 4B — created by a recurring schedule (date locked). */
    recurring: boolean;
    /** M9.2 — reusable Venue (address + keyless maps link). */
    venue?: { id: string; name: string; address: string | null; mapsUrl: string | null } | null;
  };
  /** Phase 4B — the Group's timezone (deadlines are shown / entered in it). */
  timezone: string;
  /** Phase 4B — Telegram Game Day Update status (organizers only). */
  gameDayUpdate?: { state: string; text: string; at: string | null } | null;
  canManage: boolean;
  roster: RosterPlayer[];
  counts: { PLAYING: number; MAYBE: number; NOT_PLAYING: number; NO_RESPONSE: number };
  /** M9.2 — eligible roster size (the four counts add up to it). */
  rosterSize?: number;
  /** M9.2 — the Match's Community (null = legacy Match, whole-Group roster). */
  community?: { id: string; name: string; isActive: boolean } | null;
  /** OWNER/ADMIN: the Group's active Communities (to assign one to a legacy Match). */
  communities?: Array<{ id: string; name: string }>;
  /** M9.2 — what Match Automation did (organizers; null when the Match was not created by a schedule). */
  automation?: {
    scheduleActive: boolean;
    pollDueAt: string;
    cutoffDueAt: string;
    pollPostedAt: string | null;
    cutoffCompletedAt: string | null;
    notifiedAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
    emails?: { sent: number; skipped: number; pending: number };
    catchUpExpired?: boolean;
    channel?: "telegram" | "link";
  } | null;
  defaultSelection: string[];
  generation: { id: string; date: string; updatedAt: string; teams: Array<{ teamNumber: number; players: Array<{ id: string; firstName: string; lastName: string; position: string }> }> } | null;
  // M9-B — selected chat's default player scope (ids only); chats/selection/suggestions are OWNER/ADMIN only.
  scope: { chatSelected: boolean; playerIds: string[] };
  playerPage: { path: string; visibility: "PUBLIC" | "LINK" | "PRIVATE" };
  postGame: PostGameView | null;
  telegram: {
    connected: boolean;
    chats: Array<{ ref: number; title: string }>;
    selectedChat: { ref: number; title: string; connected: boolean } | null;
    suggestedPlayerIds: string[];
    poll: { pollId: string | null; closed: boolean; postedAt: string } | null;
    unlinkedVoters: number;
    pollDelivery: { status: string; sentAt: string | null } | null;
    /** Persisted poll-posting state of the SELECTED chat (+ other chats that already have this match's poll). */
    pollPost?: PollPostView | null;
    /** The match's current poll: closed?, teams posted to it?, and its one-time closure notice. */
    closure?: { closed: boolean; teamsPosted: boolean; notice: { state: "none" | "sending" | "sent" | "failed" | "uncertain"; deliveryId: string | null } } | null;
    /** An attendance poll still OPEN in the selected chat that belongs to ANOTHER match (never used for this one). */
    otherOpenPoll?: { matchId: string; date: string; startTime: string | null; status: "SCHEDULED" | "COMPLETED" | "CANCELED"; postedAt: string } | null;
  };
};

const STATUS_LABEL: Record<Status, string> = { PLAYING: "Playing", MAYBE: "Maybe", NOT_PLAYING: "Not playing" };
const SOURCE_LABEL = { WEB: "web", TELEGRAM: "Telegram", LINK: "via match link", PERSONAL_LINK: "personal link", OVERRIDE: "organizer override" } as const;

export default function MatchWorkspace({
  organizationSlug,
  groupSlug,
  matchId,
  sport,
}: {
  organizationSlug: string;
  groupSlug: string;
  matchId: string;
  sport: SportClientView;
}) {
  const api = useCallback((path: string) => adminTenantApiPath({ organizationSlug, groupSlug, path: `/matches/${encodeURIComponent(matchId)}${path}` }), [organizationSlug, groupSlug, matchId]);
  const [view, setView] = useState<MatchView | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Fix A — a genuine 402 PLAN_LIMIT (e.g. Telegram is a Pro capability) is shown with the shared
  // notice and the right next step; every other error keeps its existing message.
  const [limit, setLimit] = useState<{ message: string; plan: string | null } | null>(null);
  const planLimitShown = (res: Response, data: unknown) => {
    const planLimit = res.ok ? null : planLimitFrom(data);
    setLimit(planLimit);
    return planLimit !== null;
  };
  const [busy, setBusy] = useState(false);
  // Selection = attendance-derived default (server: effective PLAYING) ± the
  // organizer's explicit adjustments (src/lib/matchSelection.ts). Re-derived on
  // every refresh, so attendance changes are always reflected.
  const [adjustments, setAdjustments] = useState<SelectionAdjustments>(NO_ADJUSTMENTS);
  const lastStatuses = useRef<EffectiveStatuses | null>(null);
  const [published, setPublished] = useState<PublishedGeneration | null>(null);
  // M9-B — the Match's selected Telegram chat is server state (survives reload).
  const chats = view?.telegram.chats ?? [];
  const chatRef = view?.telegram.selectedChat?.connected ? view.telegram.selectedChat.ref : null;
  // Roster presentation only (never eligibility): players added for this view, or everyone.
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [addPick, setAddPick] = useState("");
  // M9-C — LINK Groups: the organizer pastes the Group's CURRENT share link; the
  // server validates it and links the post to this Match (/share/m/<id>#token).
  const [shareUrl, setShareUrl] = useState("");
  const [edit, setEdit] = useState<{ date: string; startTime: string; locationName: string; venueId: string; deadline: string; initialDeadline: string } | null>(null);
  // Phase 4B — reopening after the deadline passed: no deadline, or a new future one.
  const [reopen, setReopen] = useState<{ choice: "none" | "new"; deadline: string; error?: string } | null>(null);
  // Manual "Send Game Day Update now" (preview → explicit confirmation → send).
  const [gameDayOpen, setGameDayOpen] = useState(false);
  // Posting to a SECOND Telegram group of this match needs an explicit confirmation (also enforced server-side).
  const [secondChat, setSecondChat] = useState<{ existing: string[]; target: string } | null>(null);
  const [noticeChecked, setNoticeChecked] = useState(false);
  // M9.2 — the Organization's Venues (loaded when the organizer edits the match).
  const [venues, setVenues] = useState<Array<{ id: string; name: string; address: string | null; isActive: boolean }>>([]);
  useEffect(() => {
    if (!edit || venues.length) return;
    fetch(adminTenantApiPath({ organizationSlug, groupSlug, path: "/venues" }), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { venues: [] }))
      .then((d) => setVenues(d.venues ?? []))
      .catch(() => {});
  }, [edit, venues.length, organizationSlug, groupSlug]);
  // Telegram state of the PUBLISHED teams, from durable MessageDelivery content hashes (server).
  const [teamsDelivery, setTeamsDelivery] = useState<TeamsDeliveryState | null>(null);
  // M9.1 — the delivery record recovery actions target (uncertain → mark as sent / retry).
  const [teamsDeliveryId, setTeamsDeliveryId] = useState<string | null>(null);
  // M9-A — Telegram team posting is hidden while an unpublished preview is on screen;
  // the post itself always sends the canonical published TeamGeneration (by id).
  const [panelMode, setPanelMode] = useState<TeamsPanelMode>("none");

  const load = useCallback(async () => {
    const res = await fetch(api(""), { cache: "no-store" });
    if (res.status === 404) return setNotFound(true);
    if (!res.ok) return;
    const data: MatchView = await res.json();
    const statuses: EffectiveStatuses = Object.fromEntries(data.roster.map((p) => [p.id, p.attendance.status]));
    setAdjustments((adj) => reconcileAdjustments(lastStatuses.current, statuses, adj));
    lastStatuses.current = statuses;
    setView(data);
    if (data.generation) setPublished({ id: data.generation.id, date: data.generation.date });
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  // After a Publish (new generation id) re-read the Match so the published teams come from the server.
  const publishedId = published?.id ?? null;
  useEffect(() => {
    if (publishedId && view?.generation?.id !== publishedId) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishedId]);

  const pollId = view?.telegram.poll?.pollId ?? null;
  const generationKey = view?.generation ? `${view.generation.id}:${view.generation.updatedAt}` : null;
  const loadTeamsDelivery = useCallback(async () => {
    if (!view?.canManage || !pollId || !view.generation) {
      setTeamsDeliveryId(null);
      return setTeamsDelivery(null);
    }
    const q = new URLSearchParams({ pollId, teamGenerationId: view.generation.id });
    const res = await fetch(`${adminTenantApiPath({ organizationSlug, groupSlug, path: "/telegram/delivery" })}?${q}`, { cache: "no-store" });
    const data = res.ok ? await res.json() : null;
    setTeamsDelivery(data?.state ?? null);
    setTeamsDeliveryId(data?.deliveryId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.canManage, pollId, generationKey, organizationSlug, groupSlug]);
  useEffect(() => {
    loadTeamsDelivery();
  }, [loadTeamsDelivery]);

  async function call(path: string, body: unknown, ok: string) {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(api(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      // M12B — closing attendance reports exactly what happened (attendance, Telegram poll, notice).
      if (planLimitShown(res, data)) setMessage(null);
      else setMessage(res.ok ? (data.state === "already_posted" ? "Already posted — nothing was sent again." : typeof data.message === "string" ? data.message : ok) : data?.error ?? "Something went wrong.");
      await load();
      return { ok: res.ok, data };
    } finally {
      setBusy(false);
    }
  }

  // M9-B — OWNER/ADMIN: add/remove a Player in the selected chat's default scope (saves only).
  async function changeScope(playerId: string, method: "POST" | "DELETE", fromSuggestion = false) {
    if (!view?.telegram.selectedChat) return;
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const path = `/channels/telegram/${view.telegram.selectedChat.ref}/players`;
      const res = await fetch(adminTenantApiPath({ organizationSlug, groupSlug, path }), {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, fromSuggestion }),
      });
      const data = await res.json().catch(() => ({}));
      if (planLimitShown(res, data)) setMessage(null);
      else setMessage(res.ok ? (method === "POST" ? "Added to this Telegram group's players." : "Removed from this Telegram group's players.") : data?.error ?? "Something went wrong.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function saveMatch(patch: Record<string, unknown>, ok: string) {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(api(""), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await res.json().catch(() => ({}));
      setMessage(res.ok ? ok : data?.error ?? "Could not save the match.");
      if (res.ok) setEdit(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function postTeams(intent: TeamsPostIntent = "post", deliveryId?: string) {
    if (!view?.telegram.poll?.pollId || !published) return;
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(adminTenantApiPath({ organizationSlug, groupSlug, path: "/telegram/close-and-post" }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pollId: view.telegram.poll.pollId, teamGenerationId: published.id, intent, ...(deliveryId ? { deliveryId } : {}), ...(shareUrl.trim() ? { shareUrl: shareUrl.trim() } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      setMessage(planLimitShown(res, data) ? null : closeAndPostFeedback(res.ok, data));
      await loadTeamsDelivery();
      await load(); // the poll's closed state + closure notice are server state
    } finally {
      setBusy(false);
    }
  }

  /** "Close Telegram poll" — the server's message says exactly what happened (closed / failed / unconfirmed + notice). */
  async function closePollAgain() {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(api("/poll/close"), { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (planLimitShown(res, data)) setMessage(null);
      else setMessage(data?.message ?? data?.error ?? (res.ok ? "Attendance poll closed in Telegram." : "Could not close the poll."));
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function noticeAction(action: "retry" | "mark_sent", deliveryId: string) {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(api("/poll/close-notice"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, deliveryId }) });
      const data = await res.json().catch(() => ({}));
      if (planLimitShown(res, data)) setMessage(null);
      else setMessage(data?.message ?? data?.error ?? "Something went wrong.");
      setNoticeChecked(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  // M9.2 — assign a Community to a legacy Match (server validates it is this Group's).
  async function setCommunity(communityId: string) {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(api(""), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ communityId }) });
      const data = await res.json().catch(() => ({}));
      setMessage(res.ok ? "Community saved for this match. Nothing was sent." : data?.error ?? "Could not save the community.");
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function addToCommunity(playerId: string) {
    if (!view?.community) return;
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(adminTenantApiPath({ organizationSlug, groupSlug, path: `/communities/${view.community.id}/players` }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId }),
      });
      setMessage(res.ok ? `Added to ${view.community.name}.` : "Could not add the player to the community.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  // M9.1 — organizer recovery for an uncertain delivery: records the decision only (the server never sends here).
  async function markTeamsSent(deliveryId: string) {
    setBusy(true);
    setMessage(null);
    setLimit(null);
    try {
      const res = await fetch(adminTenantApiPath({ organizationSlug, groupSlug, path: "/telegram/delivery" }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_sent", deliveryId }),
      });
      const data = await res.json().catch(() => ({}));
      if (planLimitShown(res, data)) setMessage(null);
      else setMessage(res.ok ? "Marked as sent. Nothing was posted to Telegram." : data?.error ?? "Could not mark the teams as sent.");
      await loadTeamsDelivery();
    } finally {
      setBusy(false);
    }
  }

  const players = useMemo(() => (view?.roster ?? []).map(({ attendance: _a, ...p }) => p as Player), [view]);
  const defaultIds = useMemo(() => view?.defaultSelection ?? [], [view]);
  // The server's confirmed attendees (effective PLAYING) — the Spotlight card re-reads its state whenever this changes.
  const attendanceKey = useMemo(() => [...defaultIds].sort().join(","), [defaultIds]);
  const selectedIds = useMemo(() => computeSelection(defaultIds, adjustments), [defaultIds, adjustments]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  // M9-B — default roster = selected chat's scope + anyone with Match state + players added here.
  // M9.2 — only the Match Community's players are selectable; outsiders with Match state are listed separately.
  const activeRoster = useMemo(() => (view?.roster ?? []).filter((p) => p.isActive && p.inCommunity !== false), [view]);
  const outsiders = useMemo(() => (view?.roster ?? []).filter((p) => p.inCommunity === false), [view]);
  const namesBy = useMemo(() => {
    const by: Record<"PLAYING" | "MAYBE" | "NOT_PLAYING" | "NO_RESPONSE", string[]> = { PLAYING: [], MAYBE: [], NOT_PLAYING: [], NO_RESPONSE: [] };
    for (const p of activeRoster) by[p.attendance.status ?? "NO_RESPONSE"].push(`${p.firstName} ${p.lastName}`);
    return by;
  }, [activeRoster]);
  const scopeSet = useMemo(() => new Set(view?.scope.playerIds ?? []), [view]);
  const visibleIds = useMemo(() => {
    const withMatchState = new Set<string>(selectedIds);
    for (const p of activeRoster) if (p.attendance.status !== null || p.attendance.participantStatus !== null) withMatchState.add(p.id);
    for (const t of view?.generation?.teams ?? []) for (const pl of t.players) withMatchState.add(pl.id);
    return new Set(
      visibleRosterIds({ rosterIds: activeRoster.map((p) => p.id), chatSelected: view?.scope.chatSelected ?? false, scopeIds: view?.scope.playerIds ?? [], withMatchState, addedIds, showAll })
    );
  }, [activeRoster, view, selectedIds, addedIds, showAll]);
  const visiblePlayers = activeRoster.filter((p) => visibleIds.has(p.id));
  const hiddenPlayers = activeRoster.filter((p) => !visibleIds.has(p.id));
  const scopeManageable = Boolean(view?.canManage && view.telegram.selectedChat?.connected);
  const suggestedPlayers = activeRoster.filter((p) => (view?.telegram.suggestedPlayerIds ?? []).includes(p.id));

  if (notFound)
    return (
      <div className="rounded-tbp-2xl border border-border bg-card p-6 text-center">
        <h1 className="text-2xl font-extrabold">Match not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">This match doesn&apos;t exist in this group.</p>
      </div>
    );
  if (!view)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading match…
      </p>
    );
  const m = view.match;
  const pg = view.postGame;
  // UI-4 — presentation only, from the real view (src/lib/matchLifecycle.ts).
  const lifecycle = matchLifecycle({
    status: m.status,
    date: m.date,
    today: todayUtcYmd(),
    attendanceClosed: m.attendanceClosed,
    playing: view.counts.PLAYING,
    teamsPublished: view.generation !== null,
    result: { saved: Boolean(pg?.result), published: Boolean(pg?.result?.published) },
    mvpPublished: Boolean(pg?.mvp?.published),
    recap: { saved: Boolean(pg?.recap?.content), published: Boolean(pg?.recap?.published) },
    summary: pg?.messages?.summary ?? null,
    canManage: view.canManage,
  });
  const next = lifecycle.next;
  const smallBtn = "inline-flex min-h-9 items-center rounded-tbp-sm px-3 text-sm font-semibold disabled:opacity-50";
  const tz = view.timezone;
  const deadlinePassed = m.attendanceDeadlineAt !== null && new Date(m.attendanceDeadlineAt).getTime() <= Date.now();
  // Phase 4B — one edit form for match details and the deadline (saved together, validated together).
  const openEdit = (focusDeadline = false) => {
    const current = toLocalInput(m.attendanceDeadlineAt, tz);
    setEdit({ date: m.date, startTime: m.startTime ?? "", locationName: m.locationName ?? "", venueId: m.venue?.id ?? "", deadline: current, initialDeadline: current });
    // Bring the deadline field into view — not focus(): on iOS that would open the date/time picker unasked.
    if (focusDeadline) setTimeout(() => document.getElementById("match-deadline")?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
  };
  const reopenAttendance = () => {
    // A passed deadline would close it again at once: the organizer chooses (atomic on the server).
    if (deadlinePassed) setReopen({ choice: "none", deadline: "" });
    else call("/attendance/close", { closed: false }, "Attendance reopened.");
  };
  const input = "h-11 rounded-tbp-md border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm";

  return (
    <div className="space-y-6">
      {/* Match header */}
      <header className="rounded-tbp-2xl border border-border bg-card p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <PhasePill phase={lifecycle.phase} label={lifecycle.phaseLabel} />
              {m.status === "COMPLETED" && <StateChip tone="done">Marked completed</StateChip>}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">{formatLongDateOnly(m.date)}</h1>
            <MatchMeta date={m.date} startTime={m.startTime} locationName={m.locationName} className="mt-1 [&>li:first-child]:hidden" />
            {/* Phase 4B — the deadline that is actually enforced, in the Group's timezone. */}
            <p className="mt-1 text-sm">
              <span className="text-muted-foreground">Attendance closes:</span>{" "}
              <span className="font-semibold">{m.attendanceDeadlineAt ? formatDeadline(m.attendanceDeadlineAt, tz) : "Manually by organizer"}</span>
              {view.canManage && !m.attendanceClosed && m.status !== "CANCELED" && (
                <button type="button" className={cn("ml-2 font-semibold text-primary underline", focusRing)} onClick={() => openEdit(true)}>
                  Edit deadline
                </button>
              )}
            </p>
            {m.venue?.address && m.venue.mapsUrl && (
              <a className={cn("mt-1 inline-block break-words text-sm font-semibold text-primary underline", focusRing)} href={m.venue.mapsUrl} target="_blank" rel="noopener noreferrer">
                📍 {m.venue.address}
              </a>
            )}
          </div>
          {/* UI-4A — match management is OWNER/ADMIN only (enforced server-side). */}
          {view.canManage && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={cn(smallBtn, "border border-input hover:bg-muted", focusRing)} onClick={() => openEdit()}>Edit</button>
            {m.status === "SCHEDULED" ? (
              <>
                <button type="button" className={cn(smallBtn, "border border-input hover:bg-muted", focusRing)} disabled={busy} onClick={() => saveMatch({ status: "COMPLETED" }, "Marked as completed.")}>Mark completed</button>
                <button type="button" className={cn(smallBtn, "border border-destructive/40 text-destructive hover:bg-destructive/5", focusRing)} disabled={busy} onClick={() => saveMatch({ status: "CANCELED" }, "Match canceled. Nothing was sent.")}>Cancel match</button>
              </>
            ) : (
              <button type="button" className={cn(smallBtn, "border border-input hover:bg-muted", focusRing)} disabled={busy} onClick={() => saveMatch({ status: "SCHEDULED" }, "Match reopened.")}>Reopen</button>
            )}
          </div>
          )}
        </div>
        {view.canManage && edit && (
          <form
            className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] [&>*]:min-w-0"
            onSubmit={(e) => {
              e.preventDefault();
              const { venueId, deadline, initialDeadline, date, ...rest } = edit;
              if (deadline && deadline >= localKickoff(date, rest.startTime)) {
                setMessage("The attendance deadline must be before kickoff.");
                return;
              }
              saveMatch(
                {
                  ...rest,
                  // Phase 4B — a recurring match's date is locked (never sent); the deadline only when changed (empty = remove it).
                  ...(m.recurring ? {} : { date }),
                  venueId: venueId || null,
                  ...(deadline !== initialDeadline ? { attendanceDeadline: deadline || null } : {}),
                },
                "Match saved. Nothing was sent."
              );
            }}
          >
            <label className="text-sm font-semibold">
              Date
              <input
                type="date"
                className={cn(input, "date-input mt-1 block w-full font-normal disabled:opacity-60")}
                value={edit.date}
                disabled={m.recurring}
                aria-describedby={m.recurring ? "match-date-locked" : undefined}
                onChange={(e) => setEdit({ ...edit, date: e.target.value })}
              />
            </label>
            <label className="text-sm font-semibold">Start time<input type="time" className={cn(input, "date-input mt-1 block w-full font-normal")} value={edit.startTime} onChange={(e) => setEdit({ ...edit, startTime: e.target.value })} /></label>
            <label className="text-sm font-semibold">
              Venue
              <select
                className={cn(input, "mt-1 block w-full font-normal")}
                value={edit.venueId}
                onChange={(e) => {
                  const v = venues.find((x) => x.id === e.target.value);
                  setEdit({ ...edit, venueId: e.target.value, ...(v ? { locationName: v.name } : {}) });
                }}
              >
                <option value="">No saved venue</option>
                {venues.filter((v) => v.isActive || v.id === edit.venueId).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">Location name<input className={cn(input, "mt-1 block w-full font-normal")} maxLength={80} placeholder="Location" value={edit.locationName} onChange={(e) => setEdit({ ...edit, locationName: e.target.value })} /></label>
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="match-deadline" className="text-sm font-semibold">
                Attendance closes <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <input
                  id="match-deadline"
                  type="datetime-local"
                  className={cn(input, "date-input w-full font-normal sm:w-64 disabled:opacity-60")}
                  value={edit.deadline}
                  disabled={m.attendanceClosed}
                  aria-describedby="match-deadline-hint"
                  onChange={(e) => setEdit({ ...edit, deadline: e.target.value })}
                />
                {edit.deadline && !m.attendanceClosed && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEdit({ ...edit, deadline: "" })}>
                    Remove deadline
                  </Button>
                )}
              </div>
              <p id="match-deadline-hint" className="mt-1 text-xs font-normal text-muted-foreground">
                {m.attendanceClosed
                  ? "Attendance is closed. Reopen it to change its deadline."
                  : `Times in ${tz} (${timeZoneAbbreviation(tz)}). Empty = you close attendance yourself. It must be in the future and before kickoff.`}
              </p>
              {m.recurring && (
                <p id="match-date-locked" className="mt-2 text-xs font-normal text-muted-foreground">
                  This match was created by a recurring schedule, so its date can&apos;t be changed here. Change its time, or cancel it and create a one-off match.
                </p>
              )}
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={busy}>Save</Button>
              <Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
            </div>
          </form>
        )}
      </header>

      <Dialog open={reopen !== null} title="Reopen attendance?" onClose={() => setReopen(null)}>
        {reopen && (
          <form
            className="space-y-3 text-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (reopen.choice === "new" && !reopen.deadline) return;
              const r = await call(
                "/attendance/close",
                { closed: false, attendanceDeadline: reopen.choice === "none" ? null : reopen.deadline },
                reopen.choice === "none" ? "Attendance reopened without a deadline." : "Attendance reopened with a new deadline."
              );
              if (r.ok) setReopen(null);
              else setReopen({ ...reopen, error: (r.data as { error?: string })?.error ?? "Could not reopen attendance." });
            }}
          >
            <p className="text-muted-foreground">
              The attendance deadline ({m.attendanceDeadlineAt ? formatDeadline(m.attendanceDeadlineAt, tz) : "—"}) has passed. Choose how attendance stays open:
            </p>
            <fieldset className="space-y-2">
              <legend className="sr-only">Reopen options</legend>
              <label className="flex items-start gap-2 rounded-tbp border border-border p-3">
                <input type="radio" name="reopen" className="mt-1" checked={reopen.choice === "none"} onChange={() => setReopen({ ...reopen, choice: "none" })} />
                <span>
                  <span className="block font-semibold">Reopen without a deadline</span>
                  <span className="block text-muted-foreground">Attendance stays open until you close it yourself.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-tbp border border-border p-3">
                <input type="radio" name="reopen" className="mt-1" checked={reopen.choice === "new"} onChange={() => setReopen({ ...reopen, choice: "new" })} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Reopen with a new deadline</span>
                  <span className="block text-muted-foreground">Attendance closes automatically at the new time (in {tz}, {timeZoneAbbreviation(tz)}).</span>
                  {reopen.choice === "new" && (
                    <input
                      type="datetime-local"
                      aria-label="New attendance deadline"
                      required
                      className="date-input mt-2 h-11 w-full rounded-tbp-md border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64 md:text-sm"
                      value={reopen.deadline}
                      onChange={(e) => setReopen({ ...reopen, deadline: e.target.value })}
                    />
                  )}
                </span>
              </label>
            </fieldset>
            {reopen.error && (
              <p role="alert" className="text-destructive">
                {reopen.error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setReopen(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || (reopen.choice === "new" && !reopen.deadline)}>
                Reopen attendance
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {limit && <PlanLimitNotice message={limit.message} plan={limit.plan} />}
      {message && (
        <p role="status" aria-live="polite" className="rounded-tbp border border-border bg-secondary px-4 py-3 text-sm font-medium text-secondary-foreground">
          {message}
        </p>
      )}

      {/* Progress + the ONE suggested next step (it points at the section holding the real control). */}
      <section aria-labelledby="progress-h" className="space-y-3 rounded-tbp-2xl bg-pitch p-4 text-pitch-foreground shadow-lift pitch-lines sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="progress-h" className="text-xs font-bold uppercase tracking-widest text-accent">Match progress</h2>
            <p className="mt-1 text-lg font-extrabold">
              {next
                ? `Next: ${next.label}`
                : lifecycle.phase === "canceled"
                  ? "This match is canceled."
                  : lifecycle.phase === "complete"
                    ? "Post-game is complete."
                    : view.canManage
                      ? "Nothing to do right now."
                      : "You're viewing this match. Owners and admins manage it."}
            </p>
          </div>
          {next && (
            <a href={next.anchor} className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-foreground hover:brightness-105", focusRing)}>
              {next.label}
              <ArrowDown className="size-4" aria-hidden="true" />
            </a>
          )}
        </div>
        <LifecycleSteps lifecycle={lifecycle} linkBase="" onDark />
      </section>

      {/* M9.3 — Share Match: the Match Link (organizers; available as soon as the Match exists) */}
      {view.canManage && <PersonalLinksCard organizationSlug={organizationSlug} groupSlug={groupSlug} matchId={m.id} />}
      {/* M13B P2 — read-only email invitation preview (website-only matches; hidden for Telegram). */}
      {view.canManage && <RsvpPreviewCard organizationSlug={organizationSlug} groupSlug={groupSlug} matchId={m.id} />}
      {view.canManage && <ShareMatchCard organizationSlug={organizationSlug} groupSlug={groupSlug} matchId={m.id} />}

      {/* M9.2 — Match Automation status (organizers) */}
      {view.canManage && view.automation && <AutomationCard a={view.automation} teamsPublished={view.generation !== null} busy={busy} onRun={async () => {
            const r = await call("/automation", {}, "");
            if (r.ok) {
              const fb = runFeedback(r.data as RunResult);
              setMessage([fb.text, ...(fb.details ?? [])].join(" "));
            }
          }} />}

      {/* Attendance */}
      <SectionCard
        id="attendance"
        title="Attendance"
        icon={<Users className="size-5" />}
        meta={m.attendanceClosed ? (deadlinePassed && m.attendanceDeadlineAt ? "Attendance closed — deadline passed" : "Attendance closed") : "Attendance open"}
      >
        {view.community ? (
          <p className="mb-3 text-sm">
            <span className="text-muted-foreground">Community:</span> <span className="font-semibold">{view.community.name}</span>
          </p>
        ) : (
          view.canManage &&
          (view.communities ?? []).length > 0 && (
            <div role="note" className="mb-3 flex flex-wrap items-center gap-2 rounded-tbp-xl border border-accent/40 bg-accent/10 p-3 text-sm">
              <span className="min-w-0 flex-1 basis-56">This match has no community yet, so every player in the group is listed. Choose the community it belongs to:</span>
              <label className="sr-only" htmlFor="match-community">Community</label>
              <select id="match-community" className="h-9 w-full min-w-0 max-w-full rounded-tbp-sm border border-input bg-card px-2 sm:w-auto" defaultValue="" disabled={busy} onChange={(e) => e.target.value && setCommunity(e.target.value)}>
                <option value="">Choose…</option>
                {(view.communities ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )
        )}
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {([
            ["PLAYING", "Playing"],
            ["MAYBE", "Maybe"],
            ["NOT_PLAYING", "Not playing"],
            ["NO_RESPONSE", "Not responded"],
          ] as const).map(([k, label]) => (
            <div key={k} className="rounded-tbp bg-muted px-3 py-2">
              <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
              <dd className="font-display text-2xl font-black tabular-nums">{view.counts[k]}</dd>
            </div>
          ))}
          <div className="col-span-2 rounded-tbp border border-border px-3 py-2 sm:col-span-1">
            <dt className="text-xs font-semibold text-muted-foreground">Roster</dt>
            <dd className="font-display text-2xl font-black tabular-nums">{view.rosterSize ?? activeRoster.length}</dd>
          </div>
        </dl>
        {view.canManage && (
          <details className="mt-3 text-sm">
            <summary className={cn("cursor-pointer font-semibold text-primary", focusRing)}>Who is in each group</summary>
            <dl className="mt-2 space-y-1">
              {([
                ["PLAYING", "Playing"],
                ["MAYBE", "Maybe"],
                ["NOT_PLAYING", "Not playing"],
                ["NO_RESPONSE", "Not responded"],
              ] as const).map(([k, label]) => (
                <div key={k} className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold">{label} ({namesBy[k].length}):</dt>
                  <dd className="min-w-0 break-words text-muted-foreground">{namesBy[k].length ? namesBy[k].join(", ") : "—"}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm" id={MATCH_TELEGRAM_GROUP_SELECTOR_ID}>
          {view.canManage && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => (m.attendanceClosed ? reopenAttendance() : call("/attendance/close", { closed: true }, "Attendance closed."))}>
            {m.attendanceClosed ? "Reopen attendance" : "Close attendance"}
          </Button>
          )}
          {/* UI-4B — while closed, attendance is read-only (the server rejects sync too): reopen first. */}
          {view.canManage && !m.attendanceClosed && view.telegram.poll && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => call("/attendance/sync", {}, "Telegram attendance synced.")}>
              Sync Telegram attendance
            </Button>
          )}
          {view.canManage &&
            (view.telegram.connected && chats.length > 0 ? (
              <>
                <label className="flex min-w-0 max-w-full flex-wrap items-center gap-2 font-semibold">
                  Telegram group
                  <select
                    className="h-9 w-full min-w-0 max-w-full rounded-tbp-sm border border-input bg-card px-2 font-normal sm:w-auto"
                    value={chatRef ?? ""}
                    disabled={busy}
                    onChange={(e) => call("/telegram-chat", { chatRef: e.target.value ? Number(e.target.value) : null }, "Telegram group saved for this match. Nothing was sent.")}
                  >
                    <option value="">— choose —</option>
                    {chats.map((c) => (
                      <option key={c.ref} value={c.ref}>{c.title}</option>
                    ))}
                  </select>
                </label>
                {/* Telegram publishing — the button follows the PERSISTED state of the selected chat (server-enforced too). */}
                {(() => {
                  const pb = pollButtonView(view.telegram.pollPost, view.telegram.selectedChat?.title ?? null);
                  const firstInSecondChat = (view.telegram.pollPost?.state ?? "not_posted") === "not_posted" && (view.telegram.pollPost?.otherChats.length ?? 0) > 0;
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant={pb.done ? "outline" : "default"}
                      disabled={busy || !pb.enabled || chatRef === null || m.status === "CANCELED" || m.attendanceClosed}
                      title={m.attendanceClosed ? "Attendance is closed. Reopen it before posting a new poll." : undefined}
                      onClick={() =>
                        firstInSecondChat
                          ? setSecondChat({ existing: view.telegram.pollPost!.otherChats, target: view.telegram.selectedChat?.title ?? "this Telegram group" })
                          : call("/poll", { chatRef, intent: "post" }, "Attendance poll posted to Telegram.")
                      }
                    >
                      {pb.done ? <CircleCheck aria-hidden="true" /> : <Send aria-hidden="true" />} {pb.label}
                    </Button>
                  );
                })()}
              </>
            ) : (
              <span className="text-muted-foreground">Players answer through the match link (Share Match). Telegram (optional): connect a group in <Link className="font-semibold text-primary underline" href={`${adminGroupSettingsPath(organizationSlug, groupSlug)}#telegram`}>Group settings</Link> to also post polls there.</span>
            ))}
        </div>
        {view.canManage && view.telegram.pollPost && (() => {
          const pb = pollButtonView(view.telegram.pollPost, view.telegram.selectedChat?.title ?? null);
          const at = view.telegram.pollPost.at ? ` · ${formatDeadline(view.telegram.pollPost.at, tz)}` : "";
          return (
            <p className={cn("mt-2 text-xs", pb.warn ? "font-semibold text-destructive" : "text-muted-foreground")} aria-live="polite">
              {pb.note ?? (view.telegram.pollPost.state === "posted" ? `Poll posted to ${view.telegram.selectedChat?.title ?? "the Telegram group"}${at}.` : `No poll posted to ${view.telegram.selectedChat?.title ?? "this Telegram group"} yet.`)}
            </p>
          );
        })()}
        {/* Phase 4B — Telegram Game Day Update status (organizers; times in the Group's timezone). */}
        {view.canManage && view.gameDayUpdate && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" aria-live="polite">
            <span>
              <span className="font-semibold">Automatic Game Day Update:</span>{" "}
              <span className={cn(view.gameDayUpdate.state === "UNCERTAIN" && "font-semibold text-destructive")}>
                {view.gameDayUpdate.text}
                {view.gameDayUpdate.at ? ` — ${formatDeadline(view.gameDayUpdate.at, tz)}` : ""}
              </span>
            </span>
            {(view.gameDayUpdate.state === "DUE" || view.gameDayUpdate.state === "RETRY") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={async () => {
                  const r = await call("/automation", {}, "");
                  if (r.ok) {
                    const fb = runFeedback(r.data as RunResult);
                    setMessage([fb.text, ...(fb.details ?? [])].join(" "));
                  }
                }}
              >
                Run now
              </Button>
            )}
            {m.status === "SCHEDULED" && (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setGameDayOpen(true)}>
                Send Game Day Update now…
              </Button>
            )}
          </div>
        )}
        {view.canManage && <GameDayUpdateDialog open={gameDayOpen} onClose={() => setGameDayOpen(false)} api={api} timezone={tz} onChanged={load} />}
        {view.canManage && (
          <Dialog open={secondChat !== null} title="Post a second attendance poll?" onClose={() => setSecondChat(null)}>
            {secondChat && (
              <div className="space-y-3 text-sm">
                <p>
                  This match already has an attendance poll in <b>{secondChat.existing.join(", ")}</b>.
                </p>
                <p>
                  Posting to <b>{secondChat.target}</b> creates a <b>separate poll</b>. Answers from both polls count (each player&apos;s latest answer wins). The original poll is not changed or closed.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setSecondChat(null);
                      await call("/poll", { chatRef, intent: "post", confirmSecondChat: true }, `Attendance poll posted to ${secondChat.target}.`);
                    }}
                  >
                    Post a separate poll to {secondChat.target}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setSecondChat(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </Dialog>
        )}
        {/* Telegram publishing — "Post teams to Telegram" closes the poll it posts to. If that close failed or wasn't
            confirmed (or attendance closed while the poll still shows as open), close it here — safe to repeat;
            M12B: it also sends the one-time closure notice if that poll was never announced (once per poll, ever). */}
        {view.canManage && view.telegram.poll && !view.telegram.poll.closed && (view.telegram.closure?.teamsPosted || m.attendanceClosed || m.status === "CANCELED") && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" role="status">
            <span className="font-semibold text-destructive">
              {view.telegram.closure?.teamsPosted
                ? "Teams were posted, but the Telegram attendance poll is still open (or closing it wasn't confirmed)."
                : m.status === "CANCELED"
                  ? "This match is canceled, but its Telegram attendance poll is still open in the chat. Closing it stops the poll and posts the one-time “Poll is closed” notice."
                  : "Attendance is closed, but the Telegram poll still shows as open in the chat. Answers given there now are not counted."}
            </span>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={closePollAgain}>
              Close Telegram poll
            </Button>
          </div>
        )}
        {view.canManage && view.telegram.closure?.notice.state === "failed" && view.telegram.closure.notice.deliveryId && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" role="status">
            <span className="font-semibold text-destructive">Telegram refused the “Poll is closed” notice — nothing was posted.</span>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => noticeAction("retry", view.telegram.closure!.notice.deliveryId!)}>
              Retry closure notice
            </Button>
          </div>
        )}
        {view.canManage && view.telegram.closure?.notice.state === "uncertain" && view.telegram.closure.notice.deliveryId && (
          <div className="mt-2 space-y-1 text-xs" role="status">
            <p className="font-semibold text-destructive">Telegram didn&apos;t confirm the “Poll is closed” notice. Check the group — it is never re-sent automatically.</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={noticeChecked} onChange={(e) => setNoticeChecked(e.target.checked)} />
              I found the “Poll is closed” notice in the Telegram group.
            </label>
            <Button type="button" variant="outline" size="sm" disabled={busy || !noticeChecked} onClick={() => noticeAction("mark_sent", view.telegram.closure!.notice.deliveryId!)}>
              Mark as sent
            </Button>
          </div>
        )}
        {view.telegram.unlinkedVoters > 0 && (
          <p className="mt-2 text-xs text-accent-foreground">
            {view.telegram.unlinkedVoters} Telegram voter(s) aren&apos;t linked to players{view.canManage ? <> — link them in <Link className="font-semibold text-primary underline" href={`${adminGroupSettingsPath(organizationSlug, groupSlug)}#telegram`}>Group settings</Link>.</> : "."}
          </p>
        )}

        {view.scope.chatSelected && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              Showing {view.telegram.selectedChat ? `${view.telegram.selectedChat.title}'s` : "this Telegram group's"} players and anyone already in this match.
            </span>
            {/* M9.2 — a Community Match already lists its whole roster (other Communities' players can't play in it). */}
            {!view.community && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-4 accent-primary" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all Group players
              </label>
            )}
            {view.canManage && hiddenPlayers.length > 0 && (
              <>
                <label className="sr-only" htmlFor="add-player-pick">Add another player</label>
                <select id="add-player-pick" className="h-9 rounded-tbp-sm border border-input bg-card px-2" value={addPick} onChange={(e) => setAddPick(e.target.value)}>
                  <option value="">+ Add another player…</option>
                  {hiddenPlayers.map((p) => (
                    <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>
                  ))}
                </select>
                <Button type="button" variant="ghost" size="sm" disabled={!addPick} onClick={() => { setAddedIds((ids) => [...ids, addPick]); setAddPick(""); }}>Add to this match</Button>
              </>
            )}
          </div>
        )}
        {scopeManageable && suggestedPlayers.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            Suggested for this Telegram group (linked players who voted there):
            {suggestedPlayers.map((p) => (
              <button key={p.id} type="button" disabled={busy} className={cn("font-semibold text-primary underline", focusRing)} onClick={() => changeScope(p.id, "POST", true)}>
                + {p.firstName} {p.lastName}
              </button>
            ))}
          </div>
        )}

        <ul className="mt-4 divide-y divide-border rounded-tbp-xl border border-border" aria-label="Player attendance">
          {visiblePlayers.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">No players to show.</li>}
          {visiblePlayers.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-44">
                <p className="truncate font-semibold">{p.firstName} {p.lastName}</p>
                <p className="text-sm">
                  {p.attendance.status ? STATUS_LABEL[p.attendance.status] : <span className="text-muted-foreground">No response</span>}
                  {p.attendance.source && <span className="text-xs text-muted-foreground"> · {SOURCE_LABEL[p.attendance.source]}</span>}
                  {p.attendance.late && <span className="text-xs font-semibold text-accent-foreground"> · late</span>}
                  {p.attendance.overridden && p.attendance.participantStatus && (
                    <span className="text-xs text-muted-foreground"> (player said {STATUS_LABEL[p.attendance.participantStatus]})</span>
                  )}
                </p>
              </div>
              {view.canManage && (
              <div className="flex flex-wrap items-center gap-1">
              {/* UI-4B — no per-player attendance changes while attendance is closed (also enforced server-side). */}
              {!m.attendanceClosed && (
              <div className="flex flex-wrap items-center gap-1">
                {/* M9.3 — highlights the server's EFFECTIVE status (override, else the player's own answer from any source). */}
                <AttendanceStatusButtons
                  playerName={`${p.firstName} ${p.lastName}`}
                  effective={p.attendance.status}
                  busy={busy}
                  onSet={(s) => call("/attendance", { playerId: p.id, status: s }, "Attendance saved.")}
                />
                {p.attendance.overridden && (
                  <button type="button" disabled={busy} className={cn("min-h-9 rounded-full px-3 text-xs font-semibold text-destructive hover:bg-destructive/5", focusRing)} onClick={() => call("/attendance", { playerId: p.id, status: null }, "Override cleared.")}>
                    Clear override
                  </button>
                )}
              </div>
              )}
                {scopeManageable &&
                  (scopeSet.has(p.id) ? (
                    <button type="button" disabled={busy} className={cn("min-h-9 rounded-full px-3 text-xs text-muted-foreground underline", focusRing)} onClick={() => changeScope(p.id, "DELETE")}>In group · remove</button>
                  ) : (
                    <button type="button" disabled={busy} className={cn("min-h-9 rounded-full px-3 text-xs text-muted-foreground underline", focusRing)} onClick={() => changeScope(p.id, "POST")}>Add to group</button>
                  ))}
              </div>
              )}
            </li>
          ))}
        </ul>
        {outsiders.length > 0 && view.community && (
          <div className="mt-4 rounded-tbp-xl border border-dashed border-border p-3 text-sm">
            <p className="font-semibold">Not in {view.community.name}</p>
            <p className="text-xs text-muted-foreground">They answered or were added to this match but aren&apos;t members of its community, so they aren&apos;t counted or selected.</p>
            <ul className="mt-2 space-y-1">
              {outsiders.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {p.firstName} {p.lastName}
                    <span className="text-muted-foreground"> · {p.attendance.status ? STATUS_LABEL[p.attendance.status] : "No response"}</span>
                  </span>
                  {view.canManage && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => addToCommunity(p.id)}>
                      Add to {view.community!.name}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {view.canManage &&
          (m.attendanceClosed ? (
            <p role="note" className="mt-2 text-sm font-medium text-muted-foreground">Attendance is closed. Reopen attendance to make changes.</p>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">The buttons set an organizer override; the player&apos;s own answer is kept.</p>
          ))}
      </SectionCard>

      {/* Teams */}
      <SectionCard id="teams" title="Teams" icon={<Shuffle className="size-5" />} meta={view.generation ? "Published for this match" : "Not published yet"}>
        {!view.canManage ? (
          // UI-4A — read-only for MEMBER: the published teams only (no generation controls).
          view.generation ? (
            <PublishedTeams teams={view.generation.teams} date={view.generation.date} sportKey={sport.key} />
          ) : (
            <p className="text-sm text-muted-foreground">Teams haven&apos;t been published for this match yet. Owners and admins build and publish teams.</p>
          )
        ) : (
        <>
        <p className="text-sm text-muted-foreground">Players marked Playing are selected. Maybe players are shown but not selected — add them if you want.</p>
        <fieldset className="mt-3">
          <legend className="sr-only">Players for team generation</legend>
          <div className="flex flex-wrap gap-2 text-sm">
            {visiblePlayers.map((p) => (
              <label key={p.id} className={cn("flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3", selectedSet.has(p.id) ? "border-primary bg-primary/5" : "border-input", p.attendance.status === "MAYBE" && "border-dashed")}>
                <input type="checkbox" className="size-4 accent-primary" checked={selectedSet.has(p.id)} onChange={() => setAdjustments((adj) => toggleSelection(defaultIds, adj, p.id))} />
                {p.firstName} {p.lastName}
                {p.attendance.status === "MAYBE" && <span className="text-xs text-accent-foreground">maybe</span>}
              </label>
            ))}
          </div>
        </fieldset>
        <CanonicalGenerateSection
          organizationSlug={organizationSlug}
          groupSlug={groupSlug}
          selectedIds={selectedIds}
          players={players}
          sport={sport}
          date={m.date}
          onDateChange={() => {}}
          onMessage={setMessage}
          publishedGeneration={published}
          onPublishedGenerationChange={setPublished}
          matchId={m.id}
          initialPublishedTeams={view.generation?.teams ?? null}
          onPanelModeChange={setPanelMode}
        />
        {/* Random Player Spotlight — saved per Match; part of the Telegram teams post (so a change refreshes its posted state). */}
        <SpotlightCard key={m.id} organizationSlug={organizationSlug} groupSlug={groupSlug} matchId={m.id} attendanceKey={attendanceKey} onChanged={loadTeamsDelivery} />
        </>
        )}
        {published && !unpublishedPreviewOnScreen(panelMode) && (
          <div className="mt-4 space-y-2 rounded-tbp-xl border border-primary/20 bg-primary/5 p-4 text-sm">
            <p className="flex items-center gap-1.5 font-semibold text-primary"><CircleCheck className="size-4" aria-hidden="true" /> Teams saved for this match.</p>
            <p className="text-xs text-muted-foreground">
              Player page:{" "}
              {view.playerPage.visibility === "LINK" ? (
                <>players open it through the match link (Share Match above); signed-in members and claimed players can also <a className="font-semibold text-primary underline" href={view.playerPage.path} target="_blank" rel="noreferrer">open it here</a></>
              ) : (
                <>
                  <a className="break-all font-semibold text-primary underline" href={view.playerPage.path} target="_blank" rel="noreferrer">{view.playerPage.path}</a>
                  {view.playerPage.visibility === "PRIVATE" && " (signed-in members and claimed players only; Telegram posts carry no link)"}
                </>
              )}
            </p>
            {view.canManage && view.playerPage.visibility === "LINK" && view.telegram.poll?.pollId && teamsDelivery !== "posted" && (
              <>
                <label className="sr-only" htmlFor="teams-share-url">Group share link (optional)</label>
                <input
                  id="teams-share-url"
                  className={cn(input, "w-full text-xs")}
                  placeholder="Optional: paste the group's current share link so the Telegram post links to this match"
                  value={shareUrl}
                  onChange={(e) => setShareUrl(e.target.value)}
                  autoComplete="off"
                />
              </>
            )}
            {view.canManage && view.telegram.connected && (() => {
              const tg = teamsTelegramStatus(view.telegram.poll, teamsDelivery);
              return (
                <p className="flex flex-wrap items-center gap-2 text-xs" data-testid="teams-telegram-status">
                  <span className="font-semibold">Telegram:</span>
                  <StateChip tone={tg.key === "posted" ? "done" : tg.key === "failed" || tg.key === "uncertain" ? "warn" : tg.key === "no_poll" ? "neutral" : "pending"}>{tg.label}</StateChip>
                </p>
              );
            })()}
            {view.canManage &&
              (view.telegram.poll?.pollId ? (
                <TeamsTelegramPost state={teamsDelivery} deliveryId={teamsDeliveryId} busy={busy} onPost={postTeams} onMarkSent={markTeamsSent} />
              ) : view.telegram.connected ? (
                <div className="space-y-2" data-testid="teams-telegram-no-poll">
                  <p className="text-muted-foreground">
                    This match has no Telegram attendance poll yet. Teams are posted to Telegram together with closing <b>this match&apos;s own</b> poll, so post its poll first
                    {view.telegram.selectedChat ? <> to <b>{view.telegram.selectedChat.title}</b></> : null}. Players can already see the teams on the match link (Share Match).
                  </p>
                  {view.telegram.otherOpenPoll && (
                    <p role="note" className="rounded-tbp-sm border border-accent/40 bg-accent/10 px-3 py-2 text-xs">
                      {view.telegram.selectedChat?.title ?? "This Telegram group"} still has an open attendance poll from{" "}
                      {view.telegram.otherOpenPoll.status === "CANCELED" ? "the canceled match" : "another match"} on {formatLongDateOnly(view.telegram.otherOpenPoll.date)}
                      {view.telegram.otherOpenPoll.startTime ? ` · ${formatStartTime(view.telegram.otherOpenPoll.startTime)}` : ""}. That poll belongs to that match, so it can&apos;t post these teams.{" "}
                      <Link className="font-semibold text-primary underline" href={canonicalAdminMatchPath(organizationSlug, groupSlug, view.telegram.otherOpenPoll.matchId)}>
                        Open that match
                      </Link>{" "}
                      to close it.
                    </p>
                  )}
                  {m.status !== "CANCELED" && (
                    <a
                      href={`#${MATCH_TELEGRAM_GROUP_SELECTOR_ID}`}
                      className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-xs font-semibold hover:bg-muted", focusRing)}
                      onClick={(e) => {
                        e.preventDefault();
                        document.getElementById(MATCH_TELEGRAM_GROUP_SELECTOR_ID)?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                    >
                      <Send className="size-3.5" aria-hidden="true" /> Go to “Post poll to Telegram”
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground">Players see the published teams on the match link (Share Match). Telegram (optional): post this match&apos;s attendance poll there first to also post the teams.</p>
              ))}
          </div>
        )}
      </SectionCard>

      {/* M9-D — Result / MVP / Recap / Match Summary (each its own section inside PostGameSection) */}
      {view.postGame && (
        <PostGameSection
          pg={view.postGame}
          canManage={view.canManage}
          busy={busy}
          act={(body, ok) => call("/post-game", body, ok)}
          request={async (body) => {
            const res = await fetch(api("/post-game"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            return { ok: res.ok, data: await res.json().catch(() => ({})) };
          }}
          notify={setMessage}
        />
      )}
    </div>
  );
}

/** M9.2 — what Match Automation did for this scheduled Match, and a safe Retry / Run now (only what is due runs). */
function AutomationCard({ a, teamsPublished, busy, onRun }: { a: NonNullable<MatchView["automation"]>; teamsPublished: boolean; busy: boolean; onRun: () => void }) {
  const at = (iso: string) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const now = Date.now();
  const e = a.emails ?? { sent: 0, skipped: 0, pending: 0 };
  const plural = (n: number) => `${n} organizer${n === 1 ? "" : "s"}`;
  const cutoffPassed = new Date(a.cutoffDueAt).getTime() <= now;
  const steps: Array<{ label: string; state: string; done: boolean }> = [
    { label: "Match", state: "Scheduled", done: true },
    {
      label: a.channel === "link" ? "Attendance link" : "Attendance poll",
      state: a.channel === "link" && a.pollPostedAt
        ? "Open — players answer on the match link"
        : a.pollPostedAt
        ? `Sent ${at(a.pollPostedAt)}`
        : new Date(a.pollDueAt).getTime() > now
          ? `Scheduled for ${at(a.pollDueAt)}`
          : cutoffPassed
            ? "Not sent"
            : "Pending",
      done: Boolean(a.pollPostedAt),
    },
    {
      label: "Attendance",
      state: a.cutoffCompletedAt ? `Ready (closed ${at(a.cutoffCompletedAt)})` : cutoffPassed ? "Closing pending" : `Open until ${at(a.cutoffDueAt)}`,
      done: Boolean(a.cutoffCompletedAt),
    },
    {
      label: "Organizers notified",
      state: a.notifiedAt
        ? `Emailed ${plural(e.sent)} ${at(a.notifiedAt)}${e.skipped ? ` · ${e.skipped} skipped (no verified email)` : ""}`
        : a.cutoffCompletedAt
          ? `Pending${e.sent ? ` (${e.sent} sent, ${e.pending} to retry)` : ""}`
          : "After the cutoff",
      done: Boolean(a.notifiedAt),
    },
    { label: "Teams", state: teamsPublished ? "Published" : a.cutoffCompletedAt ? "Awaiting organizer" : "After attendance", done: teamsPublished },
  ];
  return (
    <SectionCard id="automation" title="Automation" icon={<CalendarClock className="size-5" />} meta={a.scheduleActive ? "Recurring schedule" : "Schedule paused"}>
      <ol className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((s) => (
          <li key={s.label} className={cn("rounded-tbp border px-3 py-2", s.done ? "border-primary/25 bg-primary/5" : "border-border")}>
            <p className="text-xs font-semibold text-muted-foreground">{s.label}</p>
            <p className="font-semibold">{s.state}</p>
          </li>
        ))}
      </ol>
      {a.catchUpExpired && (
        <p role="status" className="mt-3 rounded-tbp border border-border bg-secondary px-3 py-2 text-sm">
          The automatic window for this cutoff has passed (48 hours). Use Run now to close attendance and email organizers, or manage the Match yourself.
        </p>
      )}
      {a.lastError && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-tbp-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <span className="min-w-0 flex-1 basis-56 text-destructive">{a.lastError}</span>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRun}>
            Retry
          </Button>
        </div>
      )}
      {!a.lastError && (
        <p className="mt-3 text-xs text-muted-foreground">
          {a.scheduleActive ? "Runs automatically on schedule." : "Automation is paused for this schedule; Run now still works and keeps it paused."}{" "}
          <button type="button" className="font-semibold text-primary underline disabled:opacity-50" disabled={busy} onClick={onRun}>
            Run now
          </button>{" "}
          (only what is due runs; teams are never published automatically).
        </p>
      )}
    </SectionCard>
  );
}
