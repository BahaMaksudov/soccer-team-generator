import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { detectInstallPlatform, installGuide, isStandalone, shouldOfferInstall } from "@/lib/installApp";
import { INSTALL_CAPTURE_SCRIPT, INSTALL_EVENT } from "@/lib/installCapture";

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
const UA = {
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  ipadOS: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  desktopChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  desktopEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  firefoxDesktop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
};

describe("platform detection", () => {
  it.each([
    ["iphoneSafari", 5, "ios-safari"],
    ["iphoneChrome", 5, "ios-other"],
    ["ipadOS", 5, "ios-safari"], // iPadOS reports a Mac user agent but has touch
    ["androidChrome", 5, "android"],
    ["samsung", 5, "android"],
    ["desktopChrome", 0, "desktop-chromium"],
    ["desktopEdge", 0, "desktop-chromium"],
    ["macSafari", 0, "desktop-safari"],
    ["firefoxDesktop", 0, "unsupported"],
  ] as const)("%s → %s", (k, touch, expected) => {
    expect(detectInstallPlatform({ userAgent: UA[k], maxTouchPoints: touch })).toBe(expected);
  });
});

describe("installed state = the running display mode only", () => {
  it("standalone display mode or iOS navigator.standalone", () => {
    expect(isStandalone({ displayModeStandalone: true })).toBe(true);
    expect(isStandalone({ displayModeStandalone: false, navigatorStandalone: true })).toBe(true);
    expect(isStandalone({ displayModeStandalone: false, navigatorStandalone: false })).toBe(false); // a Home Screen bookmark opens in Safari
    expect(isStandalone({ displayModeStandalone: false })).toBe(false);
  });
  it("offer: never inside the installed app; a native prompt always; otherwise any platform with instructions", () => {
    expect(shouldOfferInstall({ standalone: true, platform: "android", canPrompt: true })).toBe(false);
    expect(shouldOfferInstall({ standalone: false, platform: "unsupported", canPrompt: true })).toBe(true);
    expect(shouldOfferInstall({ standalone: false, platform: "unsupported", canPrompt: false })).toBe(false);
    expect(shouldOfferInstall({ standalone: false, platform: "ios-safari", canPrompt: false })).toBe(true);
  });
  it("nothing stores an 'installed' flag (only the homepage tip's dismissal is remembered)", () => {
    const dir = path.join(process.cwd(), "src/components/install");
    for (const f of fs.readdirSync(dir)) {
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      for (const m of src.matchAll(/localStorage\.setItem\(([^,]+),/g)) expect(m[1]).toBe("INSTALL_PROMO_DISMISSED_KEY");
      expect(src).not.toMatch(/installed["']?\s*,\s*["']?(1|true)/i);
    }
  });
});

describe("instructions", () => {
  it("iOS: Share → Add to Home Screen → Open as Web App; no automatic install; bookmark recovery", () => {
    const g = installGuide("ios-safari");
    expect(g.intro).toMatch(/don’t let websites install apps automatically/);
    expect(g.steps.join(" ")).toMatch(/Share[\s\S]*Add to Home Screen[\s\S]*Open as Web App/);
    expect(g.note).toMatch(/bookmark/);
  });
  it("every platform has a title and at least one step; no guide claims the app is installed", () => {
    for (const p of ["ios-safari", "ios-other", "android", "desktop-chromium", "desktop-safari", "unsupported"] as const) {
      const g = installGuide(p);
      expect(g.title.length).toBeGreaterThan(0);
      expect(g.steps.length).toBeGreaterThan(0);
      expect(JSON.stringify(g)).not.toMatch(/is installed|has been installed/i);
    }
  });
});

describe("wiring", () => {
  it("the capture script runs in <head> (before hydration) and suppresses only the automatic mini-infobar", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).toContain('import { INSTALL_CAPTURE_SCRIPT } from "@/lib/installCapture";'); // a plain module: the server gets the string
    expect(layout).toMatch(/<head>\s*\{\/\*[^*]*\*\/\}\s*<script dangerouslySetInnerHTML=\{\{ __html: INSTALL_CAPTURE_SCRIPT \}\} \/>\s*<\/head>/);
    expect(INSTALL_CAPTURE_SCRIPT).toContain('addEventListener("beforeinstallprompt",function(e){e.preventDefault();');
    expect(INSTALL_CAPTURE_SCRIPT).toContain('addEventListener("appinstalled"');
    expect(INSTALL_CAPTURE_SCRIPT).toContain(JSON.stringify(INSTALL_EVENT));
    expect(read("src/lib/installCapture.ts")).not.toContain('"use client"');
  });
  it("one sheet host; the legacy Apple capable tag", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout.match(/<InstallAppHost \/>/g)).toHaveLength(1);
    expect(layout).toContain('other: { "apple-mobile-web-app-capable": "yes" },');
  });
  it("entries: More sheet (mobile), account menu (desktop), marketing mobile menu, homepage tip, sign-in page", () => {
    const shell = read("src/components/app-shell/ShellClient.tsx");
    expect(shell).toContain("<InstallAppButton onActivate={() => close(false)}"); // More sheet
    expect(shell).toMatch(/\{!mobile && \(\s*<li>\s*<InstallAppButton onActivate=\{\(\) => setOpen\(false\)\}/); // desktop account menu
    expect(read("src/components/marketing/MarketingHeader.tsx")).toContain("<InstallAppButton onActivate={() => setOpen(false)}");
    expect(read("src/app/page.tsx")).toContain('<InstallAppPromo className="mt-6 lg:hidden" />');
    expect(read("src/app/login/page.tsx")).toContain('label="Install the TeamBalance app"');
  });
  it("the native prompt is only ever triggered from a user action and used once", () => {
    const store = read("src/components/install/installStore.ts");
    expect(store.match(/\.prompt\(\)/g)).toHaveLength(1);
    expect(store).toContain("w.__tbpInstallPrompt = null; // a prompt can be shown once");
    expect(read("src/components/install/InstallAppButton.tsx")).toContain("void requestInstall();");
  });
  it("still no service worker", () => {
    expect(fs.existsSync(path.join(process.cwd(), "public/sw.js"))).toBe(false);
    for (const f of fs.readdirSync(path.join(process.cwd(), "src/components/install"))) expect(read(`src/components/install/${f}`)).not.toMatch(/serviceWorker/);
  });
});
