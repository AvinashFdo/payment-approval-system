export interface CardColorScheme {
  from: string;
  to: string;
}

export const CARD_COLORS: CardColorScheme[] = [
  { from: "#4f46e5", to: "#7c3aed" }, // Indigo → Purple
  { from: "#0d9488", to: "#0891b2" }, // Teal → Cyan
  { from: "#e11d48", to: "#db2777" }, // Rose → Pink
  { from: "#d97706", to: "#b45309" }, // Amber → Dark Amber
  { from: "#475569", to: "#334155" }, // Slate
  { from: "#16a34a", to: "#15803d" }, // Green
  { from: "#2563eb", to: "#1d4ed8" }, // Blue
  { from: "#9333ea", to: "#7e22ce" }, // Purple → Dark Purple
];

/** Pick the color for the nth card (0-indexed), cycling through the palette. */
export function pickCardColor(existingCount: number): CardColorScheme {
  return CARD_COLORS[existingCount % CARD_COLORS.length];
}

/** Parse a stored colorScheme JSON string back to an object. */
export function parseColorScheme(json: string): CardColorScheme {
  try {
    return JSON.parse(json) as CardColorScheme;
  } catch {
    return CARD_COLORS[0];
  }
}
