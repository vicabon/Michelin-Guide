import type { RestaurantRecord } from '../types/michelin';

const LOCALE_PREFIX_BY_COUNTRY: Record<string, string> = {
  'Taiwan Region': 'tw/zh_TW',
  'South Korea': 'kr/ko',
  'Hong Kong SAR': 'hk/zh_HK',
  'Macau SAR': 'mo/zh_HK',
  Singapore: 'sg/zh_CN',
  Japan: 'jp/ja',
  'Chinese Mainland': 'cn/zh_CN',
  Thailand: 'th/th',
  Vietnam: 'vn/vi',
  France: 'fr/fr',
  Italy: 'it/it',
  Spain: 'es/es',
  Germany: 'de/de',
  Netherlands: 'nl/nl',
  Türkiye: 'tr/tr',
  Turkey: 'tr/tr',
  'United Kingdom': 'gb/en',
  USA: 'us/en',
  Canada: 'ca/en',
  Switzerland: 'ch/fr',
  Belgium: 'be/fr',
  Austria: 'at/de',
  Portugal: 'pt/pt',
  Denmark: 'dk/en',
  Sweden: 'se/en',
  Norway: 'no/en',
};

export function sanitizeHttpUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return '';
  } catch {
    return '';
  }
}

export function buildLocalMichelinUrl(enUrl: string, country: string): string {
  const cleanEn = sanitizeHttpUrl(enUrl);
  if (!cleanEn) return '';
  const prefix = LOCALE_PREFIX_BY_COUNTRY[country] ?? 'en';
  if (cleanEn.includes('https://guide.michelin.com/en/')) {
    return cleanEn.replace(
      'https://guide.michelin.com/en/',
      `https://guide.michelin.com/${prefix}/`
    );
  }
  return cleanEn;
}

export function buildFallbackGoogleMapsUrl(
  name: string,
  address: string,
  lat: number,
  lng: number
): string {
  const q = [name, address].filter(Boolean).join(' ').trim();
  if (q) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function buildInstagramSearchUrl(restaurant: RestaurantRecord): string {
  const query = `${restaurant.nameEn} ${restaurant.location.split(',')[0]} instagram`;
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

export function buildRecentReviewsSearchUrl(restaurant: RestaurantRecord): string {
  const city = restaurant.location.split(',')[0];
  const kw =
    restaurant.cityKey === 'seoul' || restaurant.cityKey === 'busan'
      ? '후기 브레이크타임 캐치테이블'
      : restaurant.cityKey === 'hong-kong'
        ? '食評 OpenRice 加一 訂位'
        : restaurant.cityKey === 'singapore'
          ? 'review menu price reservation'
          : '食記 評價 訂位 低消 開瓶費';
  return `https://www.google.com/search?q=${encodeURIComponent(`${restaurant.nameEn} ${city} ${kw}`)}&tbs=qdr:m3`;
}
