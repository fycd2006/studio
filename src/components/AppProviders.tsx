"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { dismissSplash } from "@/lib/splash";
import { FirebaseClientProvider } from "@/firebase/client-provider";
import { AuthProvider } from "@/lib/auth-context";
import { I18nProvider } from "@/lib/i18n-context";
import { PlansProvider } from "@/lib/plans-context";
import { TimerProvider } from "@/lib/timer-context";
import { AppShell } from "@/components/AppShell";
import { MotionProvider } from "@/components/MotionProvider";
import { FEEDBACK_PATH } from "@/lib/feedback";

const WhatsNewDialog = dynamic(
  () => import("@/components/WhatsNewDialog").then((mod) => mod.WhatsNewDialog),
  { ssr: false },
);

export function AppProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isFeedbackPage = pathname === FEEDBACK_PATH;

  useEffect(() => {
    if (isFeedbackPage) dismissSplash();
  }, [isFeedbackPage]);

  if (isFeedbackPage) return children;

  return (
    <FirebaseClientProvider>
      <AuthProvider>
        <I18nProvider>
          <PlansProvider>
            <TimerProvider>
              <MotionProvider>
                <AppShell>
                  <WhatsNewDialog />
                  {children}
                </AppShell>
              </MotionProvider>
            </TimerProvider>
          </PlansProvider>
        </I18nProvider>
      </AuthProvider>
    </FirebaseClientProvider>
  );
}
