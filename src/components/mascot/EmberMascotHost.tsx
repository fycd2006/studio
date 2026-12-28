"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useMascotStore } from "@/store/mascot-store";
import { EmberCompanionLayer } from "@/components/mascot/EmberCompanionLayer";

const EmberDrawDialog = dynamic(
  () =>
    import("@/components/mascot/EmberDrawDialog").then((mod) => ({
      default: mod.EmberDrawDialog,
    })),
  { ssr: false },
);

export function EmberMascotHost() {
  const drawOpen = useMascotStore((s) => s.drawOpen);
  const setDrawOpen = useMascotStore((s) => s.setDrawOpen);
  const selectedMascotId = useMascotStore((s) => s.selectedMascotId);
  const [hasOpenedDraw, setHasOpenedDraw] = useState(false);

  useEffect(() => {
    if (drawOpen) setHasOpenedDraw(true);
  }, [drawOpen]);

  return (
    <>
      <EmberCompanionLayer key={selectedMascotId} />
      {hasOpenedDraw && (
        <EmberDrawDialog open={drawOpen} onOpenChange={setDrawOpen} />
      )}
    </>
  );
}
