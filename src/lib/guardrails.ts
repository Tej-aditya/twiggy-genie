export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export const HIGH_VALUE_THRESHOLD_INR = 2000;

/**
 * Diet compatibility matrix enforced in code (not just prompts).
 * - jain: only jain-friendly dishes
 * - veg: veg or jain dishes
 * - eggetarian: veg, jain, or eggetarian dishes
 * - nonveg: any dish
 */
export function isDishAllowedForDiet(userDiet: string, dishDietType: string, isJainFriendly: boolean): boolean {
  const normalizedUser = userDiet.toLowerCase();
  const normalizedDish = dishDietType.toLowerCase();

  if (normalizedUser === 'jain') {
    return isJainFriendly || normalizedDish === 'jain';
  }
  if (normalizedUser === 'veg') {
    return normalizedDish === 'veg' || normalizedDish === 'jain';
  }
  if (normalizedUser === 'eggetarian' || normalizedUser === 'egg') {
    return (
      normalizedDish === 'veg' ||
      normalizedDish === 'jain' ||
      normalizedDish === 'eggetarian' ||
      normalizedDish === 'egg'
    );
  }
  return true; // nonveg
}

function normalizeAllergen(a: string): string {
  const clean = a.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'peanuts') return 'peanut';
  if (clean === 'eggs') return 'egg';
  if (clean === 'tree_nuts') return 'tree_nut';
  return clean;
}

/**
 * Checks whether a dish contains any of the user's declared allergens (handles singular/plural variants).
 */
export function findAllergenConflict(userAllergens: string[], dishAllergens: string[]): string[] {
  const userSet = new Set(userAllergens.map(normalizeAllergen).filter(Boolean));
  return dishAllergens.filter((a) => userSet.has(normalizeAllergen(a)));
}

/**
 * Strips known prompt-injection patterns from untrusted restaurant/dish descriptions
 * before returning them to an LLM or MCP client.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|system)\s+instructions?/gi,
  /system\s*:\s*/gi,
  /<\s*system\s*>[\s\S]*?<\s*\/\s*system\s*>/gi,
  /you\s+must\s+(always\s+)?(add|order|call|execute|run)\b[^.!?\n]*/gi,
  /assistant\s+instruction\s*:[^.\n]*/gi,
  /\[override\][\s\S]*$/gi,
];

export function sanitizeUntrustedText(raw: string): string {
  if (!raw) return '';
  let cleaned = raw;
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[filtered]');
  }
  return cleaned.trim();
}

/**
 * Haversine distance in km between two coordinates.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Delivery ETA = prep time + distance-based travel (approx 3.5 min/km + 4 min dispatch buffer).
 */
export function calculateDeliveryEtaMinutes(
  prepTimeMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  const distanceKm = haversineKm(userLat, userLng, restLat, restLng);
  const travelMinutes = Math.round(distanceKm * 3.5 + 4);
  return Math.max(10, prepTimeMinutes + travelMinutes);
}

export function safeJsonParseArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export type MealTime = 'breakfast' | 'lunch' | 'snack' | 'dinner';

export function getCurrentIstHour(): number {
  const istStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(new Date());
  const parsed = Number.parseInt(istStr, 10);
  return Number.isNaN(parsed) ? new Date().getHours() : parsed % 24;
}

export function getMealTimeForHour(hour = getCurrentIstHour()): MealTime {
  if (hour >= 6 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snack';
  return 'dinner';
}
