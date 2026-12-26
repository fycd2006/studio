import { Suspense } from "react";
import { LogoLoader } from "@/components/LogoLoader";
import { SchedulePageClient } from "@/components/schedule/SchedulePageClient";

export default function SchedulePage() {
  return (
    <Suspense fallback={<LogoLoader page label="載入流程表中…" />}>
      <SchedulePageClient />
    </Suspense>
  );
}
