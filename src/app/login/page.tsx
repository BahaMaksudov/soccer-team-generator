import { Suspense } from "react";
import AuthLayout from "@/components/auth/AuthLayout";
import { FormHead, InfoNote } from "@/components/auth/parts";
import { isGoogleAuthConfigured } from "@/lib/googleAuth";
import LoginClient from "./LoginClient";
import InstallAppButton from "@/components/install/InstallAppButton";

export const metadata = {
  title: "Sign In — TeamBalance Pro",
  description: "Sign in to manage your groups, matches, players, and teams.",
};

export default function LoginPage() {
  return (
    <AuthLayout headline="Welcome back to game day." body="Sign in to manage your groups, matches, players, and teams.">
      <FormHead title="Sign in" body="Welcome back to TeamBalance Pro." />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <LoginClient googleEnabled={isGoogleAuthConfigured()} />
      </Suspense>
      <InstallAppButton
        label="Install the TeamBalance app"
        className="mt-4 min-h-11 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
      />
      <InfoNote title="Just here for your game?">
        Players can view shared teams and match information without creating an account when their organizer sends them a match link.
      </InfoNote>
    </AuthLayout>
  );
}
