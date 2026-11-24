"use client";

import { useEffect, useState } from "react";
import { Smartphone, X } from "lucide-react";
import { requestInstall, useInstallView } from "./installStore";

/** Remembered dismissal of the homepage tip only (never "installed"); Install App stays in the menu. */
export const INSTALL_PROMO_DISMISSED_KEY = "tbp:install-promo-dismissed";

/** Homepage install tip on phones and tablets — dismissible, shown once until dismissed. */
export default function InstallAppPromo({ className = "" }: { className?: string }) {
  const view = useInstallView();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(INSTALL_PROMO_DISMISSED_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);
  const mobile = view.platform === "ios-safari" || view.platform === "ios-other" || view.platform === "android";
  if (!view.ready || !view.offer || !mobile || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(INSTALL_PROMO_DISMISSED_KEY, "1");
    } catch {
      /* private mode: hidden for this visit only */
    }
  };
  return (
    <aside aria-label="Install the app" data-testid="install-promo" className={`flex items-start gap-3 rounded-tbp-xl border border-primary/20 bg-primary/5 p-4 ${className}`}>
      <Smartphone className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Get the TeamBalance app</p>
        <p className="mt-0.5 text-sm text-muted-foreground">Add it to your home screen for one-tap access to your matches.</p>
        <button type="button" onClick={() => void requestInstall()} className="mt-3 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Install App
        </button>
      </div>
      <button type="button" onClick={dismiss} aria-label="Dismiss install tip" className="grid size-10 shrink-0 place-items-center rounded-tbp-sm text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
