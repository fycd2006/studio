"use client";

import { FeedbackErrorNotice } from "@/components/FeedbackErrorNotice";

export default function RouteError({ error, reset }: { error: Error; reset: () => void }) {
  return <FeedbackErrorNotice error={error} retry={reset} />;
}
