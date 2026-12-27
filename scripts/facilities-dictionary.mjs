/**
 * Dictionary of all 19 distinct FacilitiesAndServices values from ngshiheng/michelin-my-maps
 * for the 6 priority cities (plus safe fallback normalization for global values).
 */

export const FACILITIES_DICT = {
  'Cash only': {
    key: 'cash_only',
    en: 'Cash only',
    zhTW: '僅收現金',
    severity: 'warning',
  },
  'Credit cards not accepted': {
    key: 'credit_cards_not_accepted',
    en: 'Credit cards not accepted',
    zhTW: '不收信用卡',
    severity: 'warning',
  },
  'Bring your own bottle': {
    key: 'bring_your_own_bottle',
    en: 'BYOB allowed',
    zhTW: '可自帶酒水',
    severity: 'info',
  },
  'Shoes must be removed': {
    key: 'shoes_must_be_removed',
    en: 'Shoes must be removed',
    zhTW: '須脫鞋入內',
    severity: 'warning',
  },
  'Counter dining': {
    key: 'counter_dining',
    en: 'Counter dining',
    zhTW: '吧台座位',
    severity: 'info',
  },
  'Interesting wine list': {
    key: 'interesting_wine_list',
    en: 'Interesting wine list',
    zhTW: '精選酒單',
    severity: 'perk',
  },
  'Notable sake list': {
    key: 'notable_sake_list',
    en: 'Notable sake list',
    zhTW: '特色清酒單',
    severity: 'perk',
  },
  'Wheelchair access': {
    key: 'wheelchair_access',
    en: 'Wheelchair access',
    zhTW: '無障礙通道',
    severity: 'info',
  },
  'Air conditioning': {
    key: 'air_conditioning',
    en: 'Air conditioning',
    zhTW: '提供冷氣',
    severity: 'info',
  },
  'Car park': {
    key: 'car_park',
    en: 'Car park',
    zhTW: '附設停車場',
    severity: 'info',
  },
  'Valet parking': {
    key: 'valet_parking',
    en: 'Valet parking',
    zhTW: '代客泊車',
    severity: 'perk',
  },
  'Great view': {
    key: 'great_view',
    en: 'Great view',
    zhTW: '絕佳景觀',
    severity: 'perk',
  },
  'Terrace': {
    key: 'terrace',
    en: 'Terrace',
    zhTW: '戶外露台',
    severity: 'info',
  },
  'Garden or park': {
    key: 'garden_or_park',
    en: 'Garden or park',
    zhTW: '花園／庭園',
    severity: 'perk',
  },
  'Brunch': {
    key: 'brunch',
    en: 'Brunch',
    zhTW: '提供早午餐',
    severity: 'info',
  },
  'Pets allowed everywhere': {
    key: 'pets_allowed_everywhere',
    en: 'Pets allowed',
    zhTW: '全區寵物友善',
    severity: 'info',
  },
  'Pets allowed only in outdoor dining areas (patio/terrace)': {
    key: 'pets_outdoor_only',
    en: 'Pets outdoor only',
    zhTW: '僅戶外區可帶寵物',
    severity: 'info',
  },
  'Pets not allowed': {
    key: 'pets_not_allowed',
    en: 'Pets not allowed',
    zhTW: '禁帶寵物',
    severity: 'info',
  },
  'Only service animals permitted': {
    key: 'only_service_animals',
    en: 'Service animals only',
    zhTW: '僅限導盲／服務犬',
    severity: 'info',
  },
};

export function normalizeFacilityKey(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (FACILITIES_DICT[trimmed]) return FACILITIES_DICT[trimmed].key;
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}
