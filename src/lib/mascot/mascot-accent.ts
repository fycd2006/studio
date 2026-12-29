import type { Member } from "@/lib/member";
import type { Group } from "@/types/plan";
import { getUnifiedGroupBadgeParams } from "@/lib/utils";

export const DEFAULT_MASCOT_ACCENT_HEX = "#F97316";

/**
 * Resolves the logged-in member's own camp group accent color.
 * Mascot personal accessories (Ember scarf, Otter shell charm & mug) stay
 * locked to this color and never mutate when viewing other groups or drawing.
 */
export function resolveUserGroupAccentHex(
  member: Pick<Member, "campGroups"> | null | undefined,
  activeCampId: string | null | undefined,
  groups: readonly Group[],
): string {
  if (!member || !activeCampId) return DEFAULT_MASCOT_ACCENT_HEX;
  const assigned = member.campGroups?.[activeCampId];
  if (!Array.isArray(assigned) || assigned.length === 0) {
    return DEFAULT_MASCOT_ACCENT_HEX;
  }

  for (const id of assigned) {
    const key = id.trim().toLowerCase();
    if (!key) continue;
    const matched = groups.find(
      (g) => g.id === id || g.slug.toLowerCase() === key,
    );
    if (matched) {
      return getUnifiedGroupBadgeParams(matched.slug, matched.nameZh).uiBg;
    }
  }

  return DEFAULT_MASCOT_ACCENT_HEX;
}
