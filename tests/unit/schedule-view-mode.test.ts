import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleSlot } from "@/types/schedule";
import {
  computePeekPlacement,
  parseAdminScheduleViewMode,
  resolveAdminScheduleViewMode,
  slotHasExtraDetails,
} from "@/lib/schedule-view-mode";

function makeSlot(overrides: Partial<ScheduleSlot> = {}): ScheduleSlot {
  return {
    id: "slot-1",
    startMinutes: 540,
    durationMinutes: 30,
    isPinned: false,
    isFlexible: false,
    title: "報到",
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    subItems: [],
    ...overrides,
  };
}

describe("parseAdminScheduleViewMode", () => {
  it("accepts only compact and full", () => {
    assert.equal(parseAdminScheduleViewMode("compact"), "compact");
    assert.equal(parseAdminScheduleViewMode("full"), "full");
    assert.equal(parseAdminScheduleViewMode(null), null);
    assert.equal(parseAdminScheduleViewMode(undefined), null);
    assert.equal(parseAdminScheduleViewMode(""), null);
    assert.equal(parseAdminScheduleViewMode("crew"), null);
    assert.equal(parseAdminScheduleViewMode("COMPACT"), null);
  });
});

describe("resolveAdminScheduleViewMode", () => {
  it("defaults to compact on mobile and full on desktop when unset", () => {
    assert.equal(resolveAdminScheduleViewMode(null, true), "compact");
    assert.equal(resolveAdminScheduleViewMode(null, false), "full");
  });

  it("respects saved preference on both viewports", () => {
    assert.equal(resolveAdminScheduleViewMode("full", true), "full");
    assert.equal(resolveAdminScheduleViewMode("compact", false), "compact");
  });
});

describe("slotHasExtraDetails", () => {
  it("returns false for a bare slot", () => {
    assert.equal(slotHasExtraDetails(makeSlot()), false);
    assert.equal(
      slotHasExtraDetails(makeSlot({ location: "   ", assignee: "\n", remarks: "\t" })),
      false,
    );
  });

  it("returns true for each extra detail field or flag", () => {
    assert.equal(slotHasExtraDetails(makeSlot({ location: "大禮堂" })), true);
    assert.equal(slotHasExtraDetails(makeSlot({ assignee: "總召" })), true);
    assert.equal(slotHasExtraDetails(makeSlot({ remarks: "記得帶哨子" })), true);
    assert.equal(
      slotHasExtraDetails(
        makeSlot({
          subItems: [{ id: "sub-1", title: "Walk", assignee: "", location: "", remarks: "" }],
        }),
      ),
      true,
    );
    assert.equal(slotHasExtraDetails(makeSlot({ isPinned: true })), true);
    assert.equal(slotHasExtraDetails(makeSlot({ isFlexible: true })), true);
    assert.equal(slotHasExtraDetails(makeSlot(), { isRotation: true }), true);
    assert.equal(slotHasExtraDetails(makeSlot(), { hasConflict: true }), true);
    assert.equal(slotHasExtraDetails(makeSlot(), { hasDoubleBooked: true }), true);
  });
});

describe("computePeekPlacement", () => {
  it("prefers above when there is room above the row", () => {
    const result = computePeekPlacement({ top: 420, bottom: 480 }, 844, 220, 12);
    assert.equal(result.side, "above");
    assert.equal(result.top, 190);
  });

  it("falls back to below near the top of the viewport", () => {
    const result = computePeekPlacement({ top: 90, bottom: 150 }, 844, 220, 12);
    assert.equal(result.side, "below");
    assert.equal(result.top, 160);
  });

  it("clamps within viewport bounds on very short viewports", () => {
    const above = computePeekPlacement({ top: 180, bottom: 240 }, 320, 220, 12);
    assert.equal(above.side, "above");
    assert.ok(above.top >= 12);
    assert.ok(above.top <= 320 - 220 - 12);

    const below = computePeekPlacement({ top: 60, bottom: 120 }, 320, 220, 12);
    assert.equal(below.side, "below");
    assert.ok(below.top >= 12);
    assert.ok(below.top <= 320 - 220 - 12);
  });
});
