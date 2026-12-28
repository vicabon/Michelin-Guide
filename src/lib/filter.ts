import type {
  FilterState,
  RestaurantRecord,
  UserRestaurantOverride,
} from '../types/michelin';
import { AWARD_META } from './constants';

export function filterAndSortRestaurants(
  restaurants: RestaurantRecord[],
  filter: FilterState,
  overrides: Record<string, UserRestaurantOverride>,
  options?: { isTaipei?: boolean }
): RestaurantRecord[] {
  const q = filter.search.trim().toLowerCase();

  const filtered = restaurants.filter((r) => {
    if (options?.isTaipei && filter.taipeiSub !== 'all' && r.subRegion !== filter.taipeiSub) {
      return false;
    }

    if (filter.awards.length > 0 && !filter.awards.includes(r.award)) {
      return false;
    }

    // Green Star is orthogonal — it combines via AND with award tiers
    if (filter.greenStarOnly && !r.greenStar) {
      return false;
    }

    if (filter.excludeCashOnly && r.cashOnly) {
      return false;
    }

    const ov = overrides[r.id];
    if (filter.bookmarkedOnly && !ov?.bookmarked) {
      return false;
    }

    if (filter.cuisine && !r.cuisinesEn.includes(filter.cuisine)) {
      return false;
    }

    if (filter.prices.length > 0 && !filter.prices.includes(r.price)) {
      return false;
    }

    if (q) {
      const haystack = [
        r.nameEn,
        r.nameZh ?? '',
        r.nameZhTw ?? '',
        r.nameZhCn ?? '',
        r.addressEn,
        r.location,
        r.country,
        ...r.cuisinesEn,
        ...r.cuisinesLocal,
        ...r.cuisinesZh,
        r.descriptionEn,
        ov?.customLocalName ?? '',
        ov?.customLocalAddress ?? '',
        ov?.note ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filter.sort) {
      case 'name-asc':
        return a.nameEn.localeCompare(b.nameEn, 'en');
      case 'price-asc': {
        const pa = a.price.length || 99;
        const pb = b.price.length || 99;
        if (pa !== pb) return pa - pb;
        return AWARD_META[a.award].order - AWARD_META[b.award].order;
      }
      case 'price-desc': {
        const pa = a.price.length || 0;
        const pb = b.price.length || 0;
        if (pa !== pb) return pb - pa;
        return AWARD_META[a.award].order - AWARD_META[b.award].order;
      }
      case 'award':
      default: {
        const diff = AWARD_META[a.award].order - AWARD_META[b.award].order;
        if (diff !== 0) return diff;
        if (a.greenStar !== b.greenStar) return a.greenStar ? -1 : 1;
        return a.nameEn.localeCompare(b.nameEn, 'en');
      }
    }
  });

  return sorted;
}

export function collectCuisineOptions(
  restaurants: RestaurantRecord[]
): { en: string; local: string; zh: string; count: number }[] {
  const map = new Map<string, { en: string; local: string; zh: string; count: number }>();
  for (const r of restaurants) {
    for (let i = 0; i < r.cuisinesEn.length; i++) {
      const en = r.cuisinesEn[i];
      const existing = map.get(en);
      if (existing) {
        existing.count++;
      } else {
        map.set(en, {
          en,
          local: r.cuisinesLocal[i] ?? en,
          zh: r.cuisinesZh[i] ?? en,
          count: 1,
        });
      }
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.en.localeCompare(b.en, 'en'));
}
