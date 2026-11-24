"use client";

import { Download } from "lucide-react";
import { cn } from "@/lib/cn";
import { requestInstall, useInstallView } from "./installStore";

/**
 * "Install App" entry. Renders nothing on the server, inside an installed app, or where the
 * browser can't install web apps. `onActivate` lets a menu close itself first.
 */
export default function InstallAppButton({ className, onActivate, label = "Install App", showIcon = true }: { className?: string; onActivate?: () => void; label?: string; showIcon?: boolean }) {
  const view = useInstallView();
  if (!view.ready || !view.offer) return null;
  return (
    <button
      type="button"
      data-testid="install-app"
      onClick={() => {
        onActivate?.();
        void requestInstall();
      }}
      className={cn("inline-flex items-center gap-2", className)}
    >
      {showIcon && <Download className="size-[18px] shrink-0" aria-hidden="true" />}
      {label}
    </button>
  );
}
