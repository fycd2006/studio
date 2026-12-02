"use client";

import "./globals.css";
import { FeedbackErrorNotice } from "@/components/FeedbackErrorNotice";

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="zh-TW">
      <body><FeedbackErrorNotice error={error} retry={reset} /></body>
    </html>
  );
}
