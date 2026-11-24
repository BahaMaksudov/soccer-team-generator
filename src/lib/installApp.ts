/**
 * "Install App" — pure platform logic (no DOM), shared by the install button, the instruction
 * sheet and the homepage tip. Browsers decide installation; this only chooses what to offer:
 *   - a running INSTALLED app (display-mode standalone / iOS navigator.standalone) → nothing;
 *   - a captured `beforeinstallprompt` (Chrome, Edge, Samsung Internet…) → the native prompt;
 *   - otherwise → step-by-step instructions for this platform (iOS never offers a prompt).
 * Nothing is ever stored to mark the app "installed": only the running display mode counts, so
 * a Home Screen BOOKMARK (which opens in Safari) never hides the offer.
 */

export type InstallPlatform =
  | "ios-safari" // iPhone / iPad Safari: Share → Add to Home Screen
  | "ios-other" // another iOS browser (Chrome, Edge, Firefox…; iOS 16.4+ can add from Share too)
  | "android" // Android browser without a captured prompt: browser menu
  | "desktop-chromium" // Chrome / Edge on a computer: address-bar install icon or menu
  | "desktop-safari" // Safari on a Mac (Sonoma+): File → Add to Dock
  | "unsupported"; // e.g. Firefox on a computer — no web-app install

export type InstallEnvironment = {
  userAgent: string;
  /** navigator.maxTouchPoints — iPadOS reports a Mac user agent but has touch. */
  maxTouchPoints: number;
};

export function detectInstallPlatform({ userAgent: ua, maxTouchPoints }: InstallEnvironment): InstallPlatform {
  const iPadOS = /Macintosh/.test(ua) && maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || iPadOS;
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? "ios-other" : "ios-safari";
  if (/Android/.test(ua)) return "android";
  if (/Edg\/|Chrome\/|Chromium\//.test(ua) && !/OPR\//.test(ua)) return "desktop-chromium";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && /Version\//.test(ua)) return "desktop-safari";
  return "unsupported";
}

/** Running as an installed app right now (never inferred from storage). */
export function isStandalone(env: { displayModeStandalone: boolean; navigatorStandalone?: boolean }): boolean {
  return env.displayModeStandalone || env.navigatorStandalone === true;
}

/** Whether to show an "Install App" entry at all. */
export function shouldOfferInstall(p: { standalone: boolean; platform: InstallPlatform; canPrompt: boolean }): boolean {
  if (p.standalone) return false;
  return p.canPrompt || p.platform !== "unsupported";
}

export type InstallGuide = { title: string; intro: string; steps: string[]; note?: string };

/** The manual instructions for a platform (shown when there is no native prompt). */
export function installGuide(platform: InstallPlatform): InstallGuide {
  switch (platform) {
    case "ios-safari":
      return {
        title: "Install on iPhone or iPad",
        intro: "iPhone and iPad don’t let websites install apps automatically, so this takes a few taps in Safari.",
        steps: [
          "Tap the Share button (the square with an arrow). On iOS 26 it’s inside the ••• menu next to the address bar.",
          "Scroll down and tap “Add to Home Screen”.",
          "If you see “Open as Web App”, make sure it’s switched on. Then tap Add.",
          "Open TeamBalance from your Home Screen.",
        ],
        note: "If it opens inside Safari with an address bar, it was saved as a bookmark. Remove it from your Home Screen and add it again with “Open as Web App” switched on.",
      };
    case "ios-other":
      return {
        title: "Install on iPhone or iPad",
        intro: "iPhone and iPad don’t let websites install apps automatically. Safari gives the most reliable result.",
        steps: [
          "Open teambalancepro.com in Safari (in this browser, use its menu → Open in Safari, or type the address).",
          "In Safari, tap the Share button (on iOS 26 it’s inside the ••• menu), then “Add to Home Screen”.",
          "If you see “Open as Web App”, make sure it’s switched on. Then tap Add.",
        ],
        note: "Some browsers on iOS 16.4 or later also offer Share → “Add to Home Screen” directly.",
      };
    case "android":
      return {
        title: "Install on Android",
        intro: "Your browser can add TeamBalance to your home screen as an app.",
        steps: [
          "Open the browser menu (⋮ in Chrome, ≡ in Samsung Internet).",
          "Tap “Install app” or “Add to Home screen”, then confirm.",
          "Open TeamBalance from your home screen or app drawer.",
        ],
      };
    case "desktop-chromium":
      return {
        title: "Install on your computer",
        intro: "Chrome and Edge can install TeamBalance as an app with its own window.",
        steps: [
          "Click the install icon at the right end of the address bar, or",
          "Chrome: ⋮ menu → Cast, save, and share → Install page as app. Edge: ··· menu → Apps → Install this site as an app.",
          "Confirm Install. TeamBalance opens in its own window.",
        ],
      };
    case "desktop-safari":
      return {
        title: "Add to your Dock",
        intro: "Safari on macOS Sonoma or later can add TeamBalance to your Dock as an app.",
        steps: ["In Safari, choose File → Add to Dock.", "Confirm Add. TeamBalance opens in its own window from the Dock."],
      };
    default:
      return {
        title: "Install TeamBalance",
        intro: "This browser can’t install web apps.",
        steps: ["Open teambalancepro.com in Chrome, Edge or Safari to install it as an app."],
      };
  }
}
