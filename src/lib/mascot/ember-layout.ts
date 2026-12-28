export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Compute the lowest safe ground Y coordinate for Ember at horizontal position `x`,
 * ensuring Ember stands cleanly on top of any visible bottom dock, format bar, or FAB
 * rather than covering its buttons.
 */
export function computeSafeFloorY(
  x: number,
  vw: number,
  vh: number,
  obstacles: readonly RectBox[],
  bottomPadding = 18,
  clearance = 28,
): number {
  let floor = vh - bottomPadding;
  for (const obs of obstacles) {
    if (obs.width <= 0 || obs.height <= 0) continue;
    if (obs.top >= vh - 4) continue;
    if (obs.right <= 0 || obs.left >= vw) continue;
    if (x >= obs.left - clearance && x <= obs.right + clearance) {
      floor = Math.min(floor, obs.top);
    }
  }
  return Math.max(120, floor);
}

export function isOverlappingObstacle(
  x: number,
  y: number,
  obstacle: RectBox,
  padX = 28,
  padTop = 6,
): boolean {
  if (obstacle.width <= 0 || obstacle.height <= 0) return false;
  return (
    x >= obstacle.left - padX &&
    x <= obstacle.right + padX &&
    y > obstacle.top + padTop
  );
}

/**
 * Pick a safe wander target across the viewport.
 * When `dock` is present, 45% of wanders perch cleanly on a random spot along its top rim;
 * otherwise Ember walks across the viewport on `computeSafeFloorY(...)`.
 */
export function pickSafeWanderTarget(
  vw: number,
  vh: number,
  size: number,
  obstacles: readonly RectBox[],
  dock: RectBox | null,
  rng: () => number = Math.random,
): { x: number; y: number; perchFrac: number | null } {
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const roll = clamp(rng(), 0, 0.999999);
  if (dock && dock.width > 40 && dock.top < vh - 4 && roll < 0.45) {
    const frac = 0.15 + clamp(rng(), 0, 0.999999) * 0.7;
    const x = clamp(dock.left + dock.width * frac, 56, vw - 56);
    const y = Math.min(dock.top, computeSafeFloorY(x, vw, vh, obstacles));
    return { x, y, perchFrac: frac };
  }
  const margin = Math.max(58, size * 0.5);
  const span = Math.max(0, vw - margin * 2);
  const x = margin + clamp(rng(), 0, 0.999999) * span;
  const y = computeSafeFloorY(x, vw, vh, obstacles);
  return { x, y, perchFrac: null };
}
