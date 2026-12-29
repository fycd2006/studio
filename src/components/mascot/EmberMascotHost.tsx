"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/lib/auth-context";
import { usePlanNavigation } from "@/hooks/use-plans";
import { resolveUserGroupAccentHex } from "@/lib/mascot/mascot-accent";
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
  const { member } = useAuth();
  const { activeCampId, groups } = usePlanNavigation();
  const drawOpen = useMascotStore((s) => s.drawOpen);
  const setDrawOpen = useMascotStore((s) => s.setDrawOpen);
  const setBaseAccentHex = useMascotStore((s) => s.setBaseAccentHex);
  const selectedMascotId = useMascotStore((s) => s.selectedMascotId);
  const [hasOpenedDraw, setHasOpenedDraw] = useState(false);

  const userAccentHex = useMemo(
    () => resolveUserGroupAccentHex(member, activeCampId, groups),
    [member, activeCampId, groups],
  );

  useEffect(() => {
    setBaseAccentHex(userAccentHex);
  }, [userAccentHex, setBaseAccentHex]);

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
