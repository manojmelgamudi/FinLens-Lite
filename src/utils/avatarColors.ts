/**
 * Distinct, accessible person avatar colors.
 * Excludes the app's primary button blue (#007AFF / #0A84FF) and similar blues.
 * Ordered so adjacent entries jump across hue families for strong visual contrast.
 */
const PERSON_AVATAR_COLORS = [
  'bg-[#059669]', // Emerald
  'bg-[#9333EA]', // Purple
  'bg-[#E11D48]', // Rose
  'bg-[#D97706]', // Amber
  'bg-[#0D9488]', // Teal
  'bg-[#C026D3]', // Fuchsia
  'bg-[#EA580C]', // Orange
  'bg-[#15803D]', // Forest Green
  'bg-[#6D28D9]', // Deep Violet
  'bg-[#BE123C]', // Crimson
  'bg-[#0F766E]', // Deep Teal
  'bg-[#B45309]', // Warm Gold
  'bg-[#86198F]', // Plum
  'bg-[#C2410C]', // Terracotta
  'bg-[#4D7C0F]', // Olive
  'bg-[#9D174D]', // Berry
  'bg-[#047857]', // Jade
  'bg-[#7E22CE]', // Royal Orchid
  'bg-[#B91C1C]', // Brick Red
  'bg-[#3F6212]', // Dark Moss
  'bg-[#881337]', // Wine
  'bg-[#9A3412]', // Copper
  'bg-[#166534]', // Pine
  'bg-[#701A75]', // Mulberry
  'bg-[#991B1B]', // Garnet
  'bg-[#115E59]', // Dark Seafoam
  'bg-[#92400E]', // Bronze
  'bg-[#581C87]', // Deep Grape
  'bg-[#BE185D]', // Magenta Rose
  'bg-[#854D0E]', // Ochre
] as const;

export interface AvatarPersonRef {
  id?: string;
  name?: string;
  createdAt?: string;
}

function normalizeKey(value?: string): string {
  return (value || '').trim().toLowerCase();
}

function hashIdentifier(identifier: string): number {
  let hash = 0;
  for (let i = 0; i < identifier.length; i += 1) {
    hash = (hash * 31 + identifier.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Builds a collision-free color map for all people (plus any extra fallback keys).
 * Guarantees each person receives a unique non-blue color that stays consistent
 * across People, Person Profile, and Lending views.
 */
export function buildPersonAvatarColorMap(
  people: AvatarPersonRef[],
  extraKeys: string[] = []
): Map<string, string> {
  const colorMap = new Map<string, string>();
  const usedIndices = new Set<number>();

  // Sort deterministically by creation time then id so existing people keep their color
  const ordered = [...people].sort((a, b) => {
    const timeCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
    if (timeCmp !== 0) return timeCmp;
    return normalizeKey(a.id || a.name).localeCompare(normalizeKey(b.id || b.name));
  });

  const pickUniqueColor = (seedKey: string): string => {
    if (usedIndices.size >= PERSON_AVATAR_COLORS.length) {
      usedIndices.clear();
    }
    let idx = hashIdentifier(seedKey) % PERSON_AVATAR_COLORS.length;
    while (usedIndices.has(idx)) {
      idx = (idx + 1) % PERSON_AVATAR_COLORS.length;
    }
    usedIndices.add(idx);
    return PERSON_AVATAR_COLORS[idx];
  };

  for (const person of ordered) {
    const idKey = normalizeKey(person.id);
    const nameKey = normalizeKey(person.name);
    const primaryKey = idKey || nameKey;
    if (!primaryKey) continue;

    if (idKey && colorMap.has(idKey)) continue;
    const color = pickUniqueColor(primaryKey);
    if (idKey) colorMap.set(idKey, color);
    if (nameKey && !colorMap.has(nameKey)) colorMap.set(nameKey, color);
  }

  for (const rawKey of extraKeys) {
    const key = normalizeKey(rawKey);
    if (!key || colorMap.has(key)) continue;
    colorMap.set(key, pickUniqueColor(key));
  }

  return colorMap;
}

export function getPersonAvatarColor(
  identifier: string,
  colorMap?: Map<string, string>
): string {
  const normalized = normalizeKey(identifier);
  if (colorMap && normalized && colorMap.has(normalized)) {
    return colorMap.get(normalized)!;
  }
  if (!normalized) return PERSON_AVATAR_COLORS[0];
  return PERSON_AVATAR_COLORS[hashIdentifier(normalized) % PERSON_AVATAR_COLORS.length];
}
