"use client";

import { CheckCircle2, Share, SquarePlus } from "lucide-react";
import Dialog from "@/components/app/Dialog";
import { installGuide } from "@/lib/installApp";
import { closeInstallSheet, useInstallSheet, useInstallView } from "./installStore";

/**
 * The ONE "Install App" sheet of the page (mounted once in the root layout; any InstallAppButton
 * opens it). Platform instructions when there's no native prompt; after an accepted native prompt,
 * a short status — "installed" only once the browser confirms it (appinstalled).
 */
export default function InstallAppHost() {
  const sheet = useInstallSheet();
  const view = useInstallView();
  if (!sheet.open) return null;

  if (sheet.kind !== "guide") {
    const installed = sheet.kind === "installed";
    return (
      <Dialog open title={installed ? "TeamBalance is installed" : "Installing TeamBalance"} onClose={closeInstallSheet}>
        <p className="flex items-start gap-2 text-sm">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            {installed
              ? "Open TeamBalance from your home screen, app list or dock."
              : "Your browser is installing TeamBalance. When it’s done, open it from your home screen, app list or dock."}
          </span>
        </p>
        <button type="button" onClick={closeInstallSheet} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Done
        </button>
      </Dialog>
    );
  }

  const guide = installGuide(view.platform);
  const ios = view.platform === "ios-safari" || view.platform === "ios-other";
  return (
    <Dialog open title={guide.title} description={guide.intro} onClose={closeInstallSheet}>
      <ol className="space-y-3" data-testid="install-steps">
        {guide.steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-sm">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 font-display text-sm font-extrabold text-primary" aria-hidden="true">
              {i + 1}
            </span>
            <span className="pt-0.5">
              {step}
              {ios && i === 0 && <Share className="ml-1 inline size-4 align-text-bottom text-primary" aria-label="(Share icon)" />}
              {ios && i === 1 && <SquarePlus className="ml-1 inline size-4 align-text-bottom text-primary" aria-label="(Add to Home Screen icon)" />}
            </span>
          </li>
        ))}
      </ol>
      {guide.note && <p className="mt-4 rounded-tbp-sm border border-accent/40 bg-accent/10 px-3 py-2 text-xs">{guide.note}</p>}
      <button type="button" onClick={closeInstallSheet} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full border border-input bg-card px-5 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        Got it
      </button>
    </Dialog>
  );
}
