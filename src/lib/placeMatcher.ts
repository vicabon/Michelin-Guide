import type { RestaurantRecord } from '../types/michelin';

export interface PlaceCandidateLike {
  id: string;
  displayName?: string | null;
  formattedAddress?: string | null;
  location?: { lat: number; lng: number } | null;
  primaryType?: string | null;
  types?: string[] | null;
}

const FOOD_TYPES = new Set([
  'restaurant',
  'fine_dining_restaurant',
  'seafood_restaurant',
  'french_restaurant',
  'italian_restaurant',
  'japanese_restaurant',
  'sushi_restaurant',
  'chinese_restaurant',
  'korean_restaurant',
  'thai_restaurant',
  'vietnamese_restaurant',
  'indian_restaurant',
  'steak_house',
  'barbecue_restaurant',
  'ramen_restaurant',
  'noodle_shop',
  'dim_sum_restaurant',
  'cantonese_restaurant',
  'taiwanese_restaurant',
  'bistro',
  'cafe',
  'bakery',
  'bar',
  'food_court',
  'fast_food_restaurant',
  'meal_takeaway',
  'vegan_restaurant',
  'vegetarian_restaurant',
  'mediterranean_restaurant',
  'spanish_restaurant',
  'mexican_restaurant',
]);

const LODGING_TYPES = new Set([
  'lodging',
  'hotel',
  'resort_hotel',
  'extended_stay_hotel',
  'motel',
  'hostel',
  'guest_house',
  'bed_and_breakfast',
]);

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9\u4e00-\u9fff\uac00-\ud7af]+/)
    .filter((t) => t.length >= 2);
}

export function nameSimilarity(a: string, b: string): number {
  const cleanA = a.toLowerCase().trim();
  const cleanB = b.toLowerCase().trim();
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return 0.85;

  const tokensA = new Set(tokenize(cleanA));
  const tokensB = new Set(tokenize(cleanB));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  return overlap / Math.max(tokensA.size, tokensB.size);
}

export interface ScoredCandidate {
  candidate: PlaceCandidateLike;
  score: number;
  distanceMeters: number | null;
  isLodgingOnly: boolean;
  isFoodType: boolean;
}

export function scorePlaceCandidate(
  restaurant: Pick<RestaurantRecord, 'nameEn' | 'lat' | 'lng'>,
  candidate: PlaceCandidateLike
): ScoredCandidate {
  const distanceMeters = candidate.location
    ? haversineMeters(
        restaurant.lat,
        restaurant.lng,
        candidate.location.lat,
        candidate.location.lng
      )
    : null;

  const allTypes = new Set<string>(
    [candidate.primaryType, ...(candidate.types ?? [])]
      .filter((t): t is string => Boolean(t))
      .map((t) => t.toLowerCase())
  );

  const isFoodType =
    [...allTypes].some((t) => FOOD_TYPES.has(t)) ||
    [...allTypes].some((t) => t.includes('restaurant') || t.includes('food'));
  const isLodging =
    (candidate.primaryType && LODGING_TYPES.has(candidate.primaryType.toLowerCase())) ||
    [...allTypes].some((t) => LODGING_TYPES.has(t));
  const isLodgingOnly = Boolean(isLodging && !isFoodType);

  let score = 0;

  // Name match (up to 45 pts)
  const sim = nameSimilarity(restaurant.nameEn, candidate.displayName ?? '');
  score += sim * 45;

  // Distance score (up to 35 pts)
  if (distanceMeters !== null) {
    if (distanceMeters <= 80) score += 35;
    else if (distanceMeters <= 200) score += 28;
    else if (distanceMeters <= 500) score += 16;
    else if (distanceMeters <= 1200) score += 4;
    else score -= 35;
  }

  // Place type gating (prevents matching Palais de Chine Hotel instead of Le Palais!)
  if (isFoodType) {
    score += 25;
  } else if (isLodgingOnly) {
    score -= 60;
  }

  return {
    candidate,
    score: Math.round(score * 10) / 10,
    distanceMeters,
    isLodgingOnly,
    isFoodType,
  };
}

export function selectBestPlaceCandidate(
  restaurant: Pick<RestaurantRecord, 'nameEn' | 'lat' | 'lng'>,
  candidates: PlaceCandidateLike[]
): {
  best: PlaceCandidateLike | null;
  confidence: 'high' | 'medium' | 'low';
  distanceMeters: number | null;
  note: string;
} {
  if (!candidates.length) {
    return {
      best: null,
      confidence: 'low',
      distanceMeters: null,
      note: 'Google Places 未找到相符地點，請人工點擊 Google Maps 確認。',
    };
  }

  const scored = candidates
    .map((c) => scorePlaceCandidate(restaurant, c))
    .sort((a, b) => b.score - a.score);

  const nonLodging = scored.filter((s) => !s.isLodgingOnly);
  const top = nonLodging[0] ?? scored[0];

  if (top.isLodgingOnly) {
    return {
      best: top.candidate,
      confidence: 'low',
      distanceMeters: top.distanceMeters,
      note: '候選結果僅匹配到飯店本體（lodging），非獨立餐廳頁，請手動核對 Google Maps 避免誤看住宿評論。',
    };
  }

  const distNote = top.distanceMeters !== null ? `，距離 ${top.distanceMeters}m` : '';
  if (top.score >= 70 && (top.distanceMeters === null || top.distanceMeters <= 250)) {
    return {
      best: top.candidate,
      confidence: 'high',
      distanceMeters: top.distanceMeters,
      note: `高信心對齊（分數 ${top.score}${distNote}，餐飲類型驗證通過）。`,
    };
  }

  if (top.score >= 40) {
    return {
      best: top.candidate,
      confidence: 'medium',
      distanceMeters: top.distanceMeters,
      note: `中信心對齊（分數 ${top.score}${distNote}），建議順手核對分店或樓層。`,
    };
  }

  return {
    best: top.candidate,
    confidence: 'low',
    distanceMeters: top.distanceMeters,
    note: `低信心對齊（分數 ${top.score}${distNote}），可能同名或已搬遷，請務必人工確認 Google Maps。`,
  };
}
