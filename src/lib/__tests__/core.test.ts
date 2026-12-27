import { describe, expect, it } from 'vitest';
import { filterAndSortRestaurants } from '../filter';
import { buildLocalMichelinUrl, sanitizeHttpUrl } from '../michelinUrl';
import { selectBestPlaceCandidate } from '../placeMatcher';
import { formatRestaurantsCsv, formatRestaurantsMarkdown } from '../export';
import { extractCitationsFromInteraction } from '../../services/geminiAuditService';
import type { FilterState, RestaurantRecord } from '../../types/michelin';

const SAMPLE_RESTAURANTS: RestaurantRecord[] = [
  {
    id: 'amber',
    nameEn: 'Amber',
    addressEn: '7F Mandarin Oriental, Central, Hong Kong',
    location: 'Hong Kong, Hong Kong SAR',
    country: 'Hong Kong SAR',
    cityKey: 'hong-kong',
    award: '3-stars',
    greenStar: true,
    price: '$$$$',
    priceRaw: '$$$$',
    cuisinesEn: ['French Contemporary'],
    cuisinesLocal: ['時尚法國菜'],
    cuisinesZh: ['時尚法國菜'],
    lat: 22.280531,
    lng: 114.157707,
    phone: '+85221320066',
    websiteUrl: 'https://www.mandarinoriental.com/amber',
    michelinUrlEn: 'https://guide.michelin.com/en/hong-kong-region/hong-kong/restaurant/amber',
    michelinUrlLocal: 'https://guide.michelin.com/hk/zh_HK/hong-kong-region/hong-kong/restaurant/amber',
    facilities: ['interesting_wine_list'],
    cashOnly: false,
    descriptionEn: 'Signature dairy-free contemporary French cuisine.',
    inspectorDishesHintEn: 'Signature dairy-free contemporary French cuisine.',
  },
  {
    id: 'stall-cash',
    nameEn: 'Ah Hock Noodles',
    addressEn: '20 Kensington Park Rd, Singapore',
    location: 'Singapore',
    country: 'Singapore',
    cityKey: 'singapore',
    award: 'bib-gourmand',
    greenStar: false,
    price: '$',
    priceRaw: '$',
    cuisinesEn: ['Street Food'],
    cuisinesLocal: ['街头小吃'],
    cuisinesZh: ['街頭小吃'],
    lat: 1.3642,
    lng: 103.8665,
    phone: '',
    websiteUrl: '',
    michelinUrlEn: 'https://guide.michelin.com/en/singapore-region/singapore/restaurant/ah-hock',
    michelinUrlLocal: 'https://guide.michelin.com/sg/zh_CN/singapore-region/singapore/restaurant/ah-hock',
    facilities: ['cash_only'],
    cashOnly: true,
    descriptionEn: 'Classic fried Hokkien prawn mee.',
    inspectorDishesHintEn: '',
  },
  {
    id: 'fiotto',
    nameEn: 'Fiotto',
    addressEn: '2F, 219 Dalmaji-gil, Busan',
    location: 'Busan, South Korea',
    country: 'South Korea',
    cityKey: 'busan',
    award: '1-star',
    greenStar: true,
    price: '$$$',
    priceRaw: '$$$',
    cuisinesEn: ['Italian Contemporary'],
    cuisinesLocal: ['이탤리언 컨템퍼러리'],
    cuisinesZh: ['時尚義大利菜'],
    lat: 35.16127,
    lng: 129.1833,
    phone: '+82510000000',
    websiteUrl: '',
    michelinUrlEn: 'https://guide.michelin.com/en/busan-region/busan_1025838/restaurant/fiotto',
    michelinUrlLocal: 'https://guide.michelin.com/kr/ko/busan-region/busan_1025838/restaurant/fiotto',
    facilities: [],
    cashOnly: false,
    descriptionEn: 'Farm-to-table pasta.',
    inspectorDishesHintEn: '',
  },
];

const BASE_FILTER: FilterState = {
  search: '',
  awards: [],
  greenStarOnly: false,
  excludeCashOnly: false,
  bookmarkedOnly: false,
  cuisine: '',
  prices: [],
  sort: 'award',
  taipeiSub: 'all',
};

describe('orthogonal award + Green Star filtering', () => {
  it('returns restaurants matching BOTH star tier and greenStar=true', () => {
    const out = filterAndSortRestaurants(
      SAMPLE_RESTAURANTS,
      { ...BASE_FILTER, awards: ['3-stars'], greenStarOnly: true },
      {}
    );
    expect(out.map((r) => r.id)).toEqual(['amber']);

    const greenOnly = filterAndSortRestaurants(
      SAMPLE_RESTAURANTS,
      { ...BASE_FILTER, greenStarOnly: true },
      {}
    );
    expect(greenOnly.map((r) => r.id)).toEqual(['amber', 'fiotto']);
  });

  it('excludes cash-only restaurants when excludeCashOnly is true', () => {
    const out = filterAndSortRestaurants(
      SAMPLE_RESTAURANTS,
      { ...BASE_FILTER, excludeCashOnly: true },
      {}
    );
    expect(out.some((r) => r.id === 'stall-cash')).toBe(false);
    expect(out.length).toBe(2);
  });
});

describe('localized Michelin URL mapping', () => {
  it('maps Taiwan, Korea, Hong Kong, and Singapore URLs accurately', () => {
    expect(
      buildLocalMichelinUrl(
        'https://guide.michelin.com/en/taipei-region/taipei/restaurant/le-palais',
        'Taiwan Region'
      )
    ).toBe('https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/le-palais');

    expect(
      buildLocalMichelinUrl(
        'https://guide.michelin.com/en/seoul-capital-area/kr-seoul/restaurant/mingles',
        'South Korea'
      )
    ).toBe('https://guide.michelin.com/kr/ko/seoul-capital-area/kr-seoul/restaurant/mingles');

    expect(
      buildLocalMichelinUrl(
        'https://guide.michelin.com/en/hong-kong-region/hong-kong/restaurant/amber',
        'Hong Kong SAR'
      )
    ).toBe('https://guide.michelin.com/hk/zh_HK/hong-kong-region/hong-kong/restaurant/amber');

    expect(
      buildLocalMichelinUrl(
        'https://guide.michelin.com/en/singapore-region/singapore/restaurant/les-amis',
        'Singapore'
      )
    ).toBe('https://guide.michelin.com/sg/zh_CN/singapore-region/singapore/restaurant/les-amis');
  });

  it('rejects unsafe non-HTTP URLs', () => {
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeHttpUrl('data:text/html,hi')).toBe('');
    expect(sanitizeHttpUrl('https://example.com')).toBe('https://example.com/');
  });
});

describe('placeMatcher hotel-vs-restaurant entity resolution', () => {
  it('rejects a hotel lodging candidate at 0m and selects the dining venue at 25m', () => {
    const res = selectBestPlaceCandidate(
      { nameEn: 'Le Palais', lat: 25.049163, lng: 121.516889 },
      [
        {
          id: 'hotel-id',
          displayName: 'Palais de Chine Hotel Taipei',
          location: { lat: 25.049163, lng: 121.516889 },
          primaryType: 'hotel',
          types: ['hotel', 'lodging'],
        },
        {
          id: 'rest-id',
          displayName: '頤宮中餐廳 Le Palais',
          location: { lat: 25.04935, lng: 121.5170 },
          primaryType: 'cantonese_restaurant',
          types: ['restaurant', 'cantonese_restaurant'],
        },
      ]
    );
    expect(res.best?.id).toBe('rest-id');
    expect(res.confidence).toBe('high');
  });
});

describe('Gemini citation extraction', () => {
  it('extracts deduplicated verified URLs from maps, url_context, and annotation steps', () => {
    const mockInteraction = {
      steps: [
        {
          type: 'google_maps_result',
          result: [
            {
              places: [
                { name: 'Le Palais', url: 'https://maps.google.com/?cid=123' },
              ],
            },
          ],
        },
        {
          type: 'url_context_result',
          result: [
            { status: 'success', url: 'https://www.palaisdechinehotel.com/le-palais' },
            { status: 'error', url: 'https://broken.example.com' },
          ],
        },
        {
          type: 'model_output',
          content: [
            {
              annotations: [
                {
                  type: 'place_citation',
                  name: 'Le Palais',
                  url: 'https://maps.google.com/?cid=123',
                },
                {
                  type: 'url_citation',
                  title: 'Recent Review',
                  url: 'https://blog.example.com/review-2026',
                },
              ],
            },
          ],
        },
      ],
    };

    const sources = extractCitationsFromInteraction(mockInteraction);
    expect(sources.map((s) => s.url)).toEqual([
      'https://maps.google.com/?cid=123',
      'https://www.palaisdechinehotel.com/le-palais',
      'https://blog.example.com/review-2026',
    ]);
  });
});

describe('CSV and Markdown export formatting', () => {
  it('escapes commas/quotes properly and prepends UTF-8 BOM in CSV', () => {
    const csv = formatRestaurantsCsv(SAMPLE_RESTAURANTS.slice(0, 1), {
      amber: {
        restaurantId: 'amber',
        bookmarked: true,
        note: '先訂 "素食", 不要忘記',
        customLocalName: '琥珀 Amber',
        updatedAt: '2026-12-27T00:00:00Z',
      },
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"先訂 ""素食"", 不要忘記"');
    expect(csv).toContain('琥珀 Amber');
  });

  it('produces valid GFM Markdown table with green star badge', () => {
    const md = formatRestaurantsMarkdown(SAMPLE_RESTAURANTS.slice(0, 1), '香港', {});
    expect(md).toContain('# 米其林指南清單｜香港');
    expect(md).toContain('🌱');
    expect(md).toContain('[Maps](');
  });
});
