"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { detectInstallPlatform, isStandalone, shouldOfferInstall, type InstallPlatform } from "@/lib/installApp";
import { INSTALL_EVENT } from "@/lib/installCapture";

/**
 * Client state for "Install App". The browser's `beforeinstallprompt` event can fire before React
 * hydrates, so INSTALL_CAPTURE_SCRIPT (src/lib/installCapture.ts, inline in <head>) keeps it on window.__tbpInstallPrompt;
 * this store reads it from there. One instruction sheet for the whole page (InstallAppHost).
 * Nothing is persisted: "installed" is only ever the running display mode.
 */

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Win = Window & { __tbpInstallPrompt?: PromptEvent | null; __tbpAppInstalled?: boolean };

export type SheetState = { open: false } | { open: true; kind: "guide" } | { open: true; kind: "accepted" } | { open: true; kind: "installed" };

let sheet: SheetState = { open: false };
let version = 0;
const listeners = new Set<() => void>();
const notify = () => {
  version++;
  listeners.forEach((l) => l());
};
function subscribe(l: () => void) {
  listeners.add(l);
  const onEvent = () => {
    if ((window as Win).__tbpAppInstalled && sheet.open && sheet.kind === "accepted") sheet = { open: true, kind: "installed" };
    notify();
  };
  window.addEventListener(INSTALL_EVENT, onEvent);
  return () => {
    listeners.delete(l);
    window.removeEventListener(INSTALL_EVENT, onEvent);
  };
}

export function openInstallSheet() {
  sheet = { open: true, kind: "guide" };
  notify();
}
export function closeInstallSheet() {
  sheet = { open: false };
  notify();
}
export const currentSheet = () => sheet;

/**
 * The user asked to install: the native prompt when the browser offered one (from this click),
 * otherwise the instructions for this platform.
 */
let prompting = false;
export async function requestInstall(): Promise<"prompted-accepted" | "prompted-dismissed" | "guide" | "busy"> {
  // A second tap while the native prompt is up must not open anything else (no duplicate prompts).
  if (prompting) return "busy";
  const w = window as Win;
  const event = w.__tbpInstallPrompt;
  if (!event) {
    openInstallSheet();
    return "guide";
  }
  w.__tbpInstallPrompt = null; // a prompt can be shown once; the browser may offer a new one later
  prompting = true;
  notify();
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "accepted") {
      // Accepted ≠ installed yet; `appinstalled` (when the browser sends it) confirms it.
      sheet = { open: true, kind: w.__tbpAppInstalled ? "installed" : "accepted" };
      notify();
      return "prompted-accepted";
    }
    return "prompted-dismissed";
  } catch {
    openInstallSheet();
    return "guide";
  } finally {
    prompting = false;
  }
}

function readStandalone(): boolean {
  const mm = (q: string) => window.matchMedia?.(q).matches ?? false;
  return isStandalone({
    displayModeStandalone: mm("(display-mode: standalone)") || mm("(display-mode: fullscreen)") || mm("(display-mode: minimal-ui)") || mm("(display-mode: window-controls-overlay)"),
    navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
  });
}

export type InstallView = { ready: boolean; standalone: boolean; platform: InstallPlatform; canPrompt: boolean; offer: boolean };
const SERVER_VIEW: InstallView = { ready: false, standalone: false, platform: "unsupported", canPrompt: false, offer: false };

/** What the page may offer right now. `ready` is false on the server and the first client render (no hydration mismatch). */
export function useInstallView(): InstallView {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const [mounted, setMounted] = useState(false);
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    setMounted(true);
    setStandalone(readStandalone());
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onChange = () => setStandalone(readStandalone());
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  }, []);
  if (!mounted) return SERVER_VIEW;
  const platform = detectInstallPlatform({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0 });
  const canPrompt = !!(window as Win).__tbpInstallPrompt;
  return { ready: true, standalone, platform, canPrompt, offer: shouldOfferInstall({ standalone, platform, canPrompt }) };
}

/** Re-render on sheet changes. */
export function useInstallSheet(): SheetState {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return sheet;
}
