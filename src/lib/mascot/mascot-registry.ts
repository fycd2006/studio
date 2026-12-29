export type MascotId =
  | "ember"
  | "capybara"
  | "otter"
  | "turtle"
  | "hamster"
  | "red-panda"
  | "shima-enaga";

export interface MascotDefinition {
  id: MascotId;
  nameZh: string;
  nameEn: string;
  contraptionZh: string;
  contraptionEn: string;
  available: boolean;
  previewSrc?: string;
  accentHex: string;
}

export const MASCOT_CATALOG: readonly MascotDefinition[] = [
  {
    id: "ember",
    nameZh: "小炭火",
    nameEn: "Ember",
    contraptionZh: "拉霸機",
    contraptionEn: "Slot Machine",
    available: true,
    previewSrc: "/mascots/ember/ember_idle.webp",
    accentHex: "#F97316",
  },
  {
    id: "capybara",
    nameZh: "水豚",
    nameEn: "Capybara",
    contraptionZh: "扭蛋機",
    contraptionEn: "Gashapon",
    available: false,
    accentHex: "#D97706",
  },
  {
    id: "otter",
    nameZh: "海獺",
    nameEn: "Otter",
    contraptionZh: "抱籤筒",
    contraptionEn: "Fortune Sticks",
    available: true,
    previewSrc: "/mascots/otter/body_idle.webp",
    accentHex: "#0284C7",
  },
  {
    id: "turtle",
    nameZh: "小龜",
    nameEn: "Turtle",
    contraptionZh: "池邊釣籤",
    contraptionEn: "Pond Fishing",
    available: false,
    accentHex: "#10B981",
  },
  {
    id: "hamster",
    nameZh: "倉鼠",
    nameEn: "Hamster",
    contraptionZh: "滾輪抽籤",
    contraptionEn: "Wheel Spinner",
    available: false,
    accentHex: "#F59E0B",
  },
  {
    id: "red-panda",
    nameZh: "紅熊貓",
    nameEn: "Red Panda",
    contraptionZh: "帆布袋",
    contraptionEn: "Tote Bag Draw",
    available: false,
    accentHex: "#EA580C",
  },
  {
    id: "shima-enaga",
    nameZh: "小雪球",
    nameEn: "Snowball",
    contraptionZh: "風鈴籤牌",
    contraptionEn: "Wind Chime",
    available: true,
    previewSrc: "/mascots/shima-enaga/bird_idle.webp",
    accentHex: "#38BDF8",
  },
] as const;

export function resolveAvailableMascotId(raw?: string | null): MascotId {
  if (!raw) return "ember";
  const match = MASCOT_CATALOG.find((item) => item.id === raw && item.available);
  return match ? match.id : "ember";
}
