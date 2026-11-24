
// import "./globals.css";
// import SiteHeader from "@/components/SiteHeader";

// export const metadata = {
//   title: "Soccer Team Generator",
//   description: "Pickup soccer team generator",
// };

// export default function RootLayout({ children }: { children: React.ReactNode }) {
//   return (
//     <html lang="en">
//       <body className="min-h-screen bg-slate-50 text-slate-900">
//         <SiteHeader />

//         <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>

//         <footer className="border-t bg-white mt-12 print:hidden">
//           <div className="max-w-6xl mx-auto px-4 py-6 text-sm text-slate-600">
//             © {new Date().getFullYear()} Pickup Soccer Team Generator
//           </div>
//         </footer>
//       </body>
//     </html>
//   );
// }

// import "./globals.css";
// import SiteHeader from "@/components/SiteHeader";
// import { getTeamName } from "@/lib/settings";

// export const metadata = {
//   title: "Soccer Team Generator",
//   description: "Pickup soccer team generator",
// };

// export default function RootLayout({ children }: { children: React.ReactNode }) {
//   return (
//     <html lang="en">
//       <body className="min-h-screen text-slate-900 relative overflow-x-hidden">
        
//         {/* ✅ Background image (faded) */}
//         <div
//           className="fixed inset-0 -z-10 bg-center bg-cover"
//           style={{
//             backgroundImage: "url('/SoccerTeam.jpg')",
//             opacity: 0.85,            // 👈 control fade here
//           }}
//         />

//         {/* Optional white overlay to keep text readable */}
//         <div className="fixed inset-0 -z-10 bg-white/70" />

//         <SiteHeader teamName={getTeamName}/>

//         <main className="max-w-6xl mx-auto px-4 py-6">
//           {children}
//         </main>

//         <footer className="border-t bg-white/80 mt-12 print:hidden">
//           <div className="max-w-6xl mx-auto px-4 py-6 text-sm text-slate-600">
//             © {new Date().getFullYear()} Pickup Soccer Team Generator
//           </div>
//         </footer>
//       </body>
//     </html>
//   );
// }


import "./globals.css";
import type { Metadata, Viewport } from "next";
import { fontVariableClasses } from "./fonts";
import { PWA_THEME_COLOR } from "@/lib/pwa";
import { headers } from "next/headers";
import LegacyChrome from "@/components/LegacyChrome";
import ChromeBoundaryGuard from "@/components/ChromeBoundaryGuard";
import { CHROME_HEADER, chromeModeFromHeader } from "@/lib/chrome";
import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";
import InstallAppHost from "@/components/install/InstallAppHost";
import { INSTALL_CAPTURE_SCRIPT } from "@/lib/installCapture";
import { getTeamName } from "@/lib/settings";

// UI-0 — design-system fonts (Archivo display / Manrope body), self-hosted from
// src/app/fonts (next/font/local — no Google Fonts request at build or run time).
// Only the CSS VARIABLES are attached to <html>; globals.css composes them into
// --font-tbp-display / --font-tbp-body, used via the display/body utilities.
export const dynamic = "force-dynamic";
export const revalidate = 0;


// M7 — product branding is sport-neutral (Group pages carry their own sport wording).
export const metadata: Metadata = {
  title: "TeamBalance Pro",
  description: "Balanced teams for pickup sports",
  // Installable app (src/app/manifest.ts): name under the home-screen icon / in the app switcher.
  applicationName: "TeamBalance Pro",
  appleWebApp: { capable: true, title: "TeamBalance", statusBarStyle: "default" },
  // Next.js emits only the standard "mobile-web-app-capable"; older iOS versions still read the Apple name.
  other: { "apple-mobile-web-app-capable": "yes" },
  // iOS must not turn scores, dates or times into phone-number links.
  formatDetection: { telephone: false },
  // Brand icons — generated from public/branding/teambalancefavicon.png (scaled, never cropped);
  // the Apple icon is the same mark on a full-bleed tile (scripts/generate-pwa-icons.mjs).
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icons/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/icons/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

// viewport-fit=cover makes env(safe-area-inset-*) real on notched iPhones (the mobile bottom
// navigation already pads with it); zooming stays allowed (accessibility).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: PWA_THEME_COLOR,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // UI-1 — server-side chrome decision from the middleware tag (src/lib/chrome.ts).
  const mode = chromeModeFromHeader((await headers()).get(CHROME_HEADER));
  const teamName = mode === "legacy" ? await getTeamName() : "";

  return (
    <html lang="en" className={fontVariableClasses}>
      <head>
        {/* Install App — keep the browser's install prompt even if it fires before hydration (src/components/install/installStore.ts). */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
      </head>
      {/* Side safe areas: viewport-fit=cover lets landscape content reach under an iPhone notch (0 elsewhere). */}
      <body className="min-h-screen text-slate-900 relative overflow-x-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        {/* UI-1/UI-2 — old global chrome for every route except the redesigned homepage and auth screens. */}
        <ChromeBoundaryGuard mode={mode} />
        {mode === "redesign" ? children : <LegacyChrome teamName={teamName}>{children}</LegacyChrome>}
        {/* GA4 — opt-in, Production hostname + allowlisted pages only (src/lib/analytics/ga.ts). */}
        <GoogleAnalytics />
        {/* Install App — the one instruction sheet for every "Install App" entry. */}
        <InstallAppHost />
      </body>
    </html>
  );
}