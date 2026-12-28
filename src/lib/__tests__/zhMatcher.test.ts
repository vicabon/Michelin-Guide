import { describe, expect, it } from 'vitest';
import { pinyin } from 'pinyin-pro';
import {
  buildSlugCalibrationDiff,
  computePhoneticScore,
  extractMichelinRestaurantSlug,
  parseMichelinListingHtml,
  parseOfficialChineseListText,
  runZeroTokenBipartiteMatch,
  solveBipartiteMatching,
} from '../zhMatcher';
import { filterAndSortRestaurants } from '../filter';
import { buildLocalMichelinUrl } from '../michelinUrl';
import type { FilterState, RestaurantRecord } from '../../types/michelin';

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

describe('localized Michelin URL mapping', () => {
  it('maps Chinese Mainland Michelin links to sg/zh_CN', () => {
    expect(
      buildLocalMichelinUrl(
        'https://guide.michelin.com/en/beijing-municipality/beijing/restaurant/chao-shang-chao',
        'Chinese Mainland'
      )
    ).toBe(
      'https://guide.michelin.com/sg/zh_CN/beijing-municipality/beijing/restaurant/chao-shang-chao'
    );
  });
});

describe('phonetic scoring & Hungarian bipartite matching', () => {
  it('scores exact pinyin matches like 劳松扁食店 -> Lao Song Bian Shi Dian as 1.0', () => {
    const res = computePhoneticScore('劳松扁食店', 'Lao Song Bian Shi Dian', pinyin as never);
    expect(res.score).toBe(1);
    expect(res.exactPinyin).toBe(true);
  });

  it('matches official list closed-set via Hungarian algorithm', () => {
    const rests: RestaurantRecord[] = [
      {
        id: 'lao-song',
        nameEn: 'Lao Song Bian Shi Dian',
        addressEn: 'Xiamen',
        location: 'Xiamen, Chinese Mainland',
        country: 'Chinese Mainland',
        cityKey: null,
        award: 'bib-gourmand',
        greenStar: false,
        price: '$',
        priceRaw: '$',
        cuisinesEn: ['Small eats'],
        cuisinesLocal: ['小吃'],
        cuisinesZh: ['小吃'],
        lat: 24.46,
        lng: 118.07,
        phone: '+865922988692',
        websiteUrl: '',
        michelinUrlEn: '',
        michelinUrlLocal: '',
        facilities: [],
        cashOnly: false,
        descriptionEn: '',
        inspectorDishesHintEn: '',
      },
      {
        id: 'ming-yue',
        nameEn: 'Ming Yue Xia Mian (Xiahe Road)',
        addressEn: 'Xiamen',
        location: 'Xiamen, Chinese Mainland',
        country: 'Chinese Mainland',
        cityKey: null,
        award: 'bib-gourmand',
        greenStar: false,
        price: '$',
        priceRaw: '$',
        cuisinesEn: ['Noodles'],
        cuisinesLocal: ['麵食'],
        cuisinesZh: ['麵食'],
        lat: 24.46,
        lng: 118.07,
        phone: '+865922028139',
        websiteUrl: '',
        michelinUrlEn: '',
        michelinUrlLocal: '',
        facilities: [],
        cashOnly: false,
        descriptionEn: '',
        inspectorDishesHintEn: '',
      },
      {
        id: 'aventure',
        nameEn: 'Aventure.',
        addressEn: 'Xiamen',
        location: 'Xiamen, Chinese Mainland',
        country: 'Chinese Mainland',
        cityKey: null,
        award: 'selected',
        greenStar: false,
        price: '$$$$',
        priceRaw: '$$$$',
        cuisinesEn: ['Innovative'],
        cuisinesLocal: ['創新菜'],
        cuisinesZh: ['創新菜'],
        lat: 24.46,
        lng: 118.07,
        phone: '',
        websiteUrl: '',
        michelinUrlEn: '',
        michelinUrlLocal: '',
        facilities: [],
        cashOnly: false,
        descriptionEn: '',
        inspectorDishesHintEn: '',
      },
    ];

    const listText = `
1. 劳松扁食店 必比登
2. 明月虾面(厦禾路) ★
• Aventure.
`;
    const parsed = parseOfficialChineseListText(listText);
    expect(parsed).toEqual(['劳松扁食店', '明月虾面(厦禾路)', 'Aventure.']);

    const out = runZeroTokenBipartiteMatch(rests, parsed, pinyin as never);
    const byId = Object.fromEntries(out.matched.map((m) => [m.restaurant.id, m.zhName]));
    expect(byId['lao-song']).toBe('劳松扁食店');
    expect(byId['ming-yue']).toBe('明月虾面(厦禾路)');
    expect(byId['aventure']).toBe('Aventure.');
    expect(out.unmatchedRestaurants).toHaveLength(0);
  });

  it('solves rectangular maximum-weight assignment accurately', () => {
    const pairs = solveBipartiteMatching([
      [10, 100, 1],
      [90, 95, 2],
    ]);
    expect(pairs.map((p) => [p.row, p.col]).sort()).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });
});

describe('bidirectional Traditional / Simplified Chinese search', () => {
  it('matches both Traditional and Simplified Chinese queries via nameZhTw / nameZhCn', () => {
    const list: RestaurantRecord[] = [
      {
        id: 'lao-song',
        nameEn: 'Lao Song Bian Shi Dian',
        nameZh: '劳松扁食店',
        nameZhTw: '勞松扁食店',
        nameZhCn: '劳松扁食店',
        addressEn: 'Xiamen',
        location: 'Xiamen, Chinese Mainland',
        country: 'Chinese Mainland',
        cityKey: null,
        award: 'bib-gourmand',
        greenStar: false,
        price: '$',
        priceRaw: '$',
        cuisinesEn: ['Small eats'],
        cuisinesLocal: ['小吃'],
        cuisinesZh: ['小吃'],
        lat: 24.46,
        lng: 118.07,
        phone: '',
        websiteUrl: '',
        michelinUrlEn: '',
        michelinUrlLocal: '',
        facilities: [],
        cashOnly: false,
        descriptionEn: '',
        inspectorDishesHintEn: '',
      },
    ];
    expect(
      filterAndSortRestaurants(list, { ...BASE_FILTER, search: '勞松' }, {}).length
    ).toBe(1);
    expect(
      filterAndSortRestaurants(list, { ...BASE_FILTER, search: '劳松' }, {}).length
    ).toBe(1);
  });
});

describe('Scheme 4: HTML slug extraction, parsing, and diff calibration', () => {
  it('extracts lowercase restaurant slugs and ignores hotel URLs', () => {
    expect(
      extractMichelinRestaurantSlug(
        'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/yu-kapo-1198592?utm_source=x#top'
      )
    ).toBe('yu-kapo-1198592');
    expect(
      extractMichelinRestaurantSlug('/tw/zh_TW/taipei-region/taipei/restaurant/silks-house')
    ).toBe('silks-house');
    expect(
      extractMichelinRestaurantSlug(
        'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/hotel/palais-de-chine'
      )
    ).toBeNull();
  });

  it('parses Michelin listing HTML prioritizing heading text and skipping boilerplate/hotels', () => {
    const html = `
      <div class="card__menu">
        <a href="/tw/zh_TW/taipei-region/taipei/restaurant/yu-kapo-1198592"><img alt="Yu Kapo" /></a>
        <a href="/tw/zh_TW/taipei-region/taipei/restaurant/yu-kapo-1198592">可供訂位</a>
        <h3 class="card__menu-content--title">
          <a href="/tw/zh_TW/taipei-region/taipei/restaurant/yu-kapo-1198592">彧割烹</a>
        </h3>
      </div>
      <div class="card__menu">
        <h3><a href="/tw/zh_TW/taipei-region/taipei/restaurant/wok-by-o-bond">Wok by O&#39;BOND</a></h3>
      </div>
      <div class="card__hotel">
        <h3><a href="/tw/zh_TW/taipei-region/taipei/hotel/regent-taipei">Regent Taipei</a></h3>
      </div>
    `;
    const cards = parseMichelinListingHtml(html);
    expect(cards).toHaveLength(2);
    expect(cards.find((c) => c.slug === 'yu-kapo-1198592')?.title).toBe('彧割烹');
    expect(cards.find((c) => c.slug === 'wok-by-o-bond')?.title).toBe("Wok by O'BOND");
  });

  it('splits accumulated slug entries into newResolved, diffs, unchangedCount, and ignoredSlugs', () => {
    const base = {
      addressEn: 'Taipei',
      location: 'Taipei, Taiwan',
      country: 'Taiwan',
      cityKey: 'taipei' as const,
      award: '1-star' as const,
      greenStar: false,
      price: '$$$' as const,
      priceRaw: '$$$',
      cuisinesEn: ['Contemporary'],
      cuisinesLocal: ['現代菜'],
      cuisinesZh: ['現代菜'],
      lat: 25.05,
      lng: 121.55,
      phone: '',
      websiteUrl: '',
      michelinUrlEn: '',
      facilities: [],
      cashOnly: false,
      descriptionEn: '',
      inspectorDishesHintEn: '',
    };
    const rests: RestaurantRecord[] = [
      {
        ...base,
        id: 'yu-kapo',
        nameEn: 'Yu Kapo',
        michelinUrlLocal: 'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/yu-kapo-1198592',
      },
      {
        ...base,
        id: 'wok',
        nameEn: "Wok by O'BOND",
        michelinUrlLocal: 'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/wok-by-o-bond',
      },
      {
        ...base,
        id: 'shinyeh',
        nameEn: 'Shin Yeh Taiwanese Signature',
        nameZh: '欣葉・鐘菜',
        michelinUrlLocal: 'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/shin-yeh-taiwanese-signature',
      },
      {
        ...base,
        id: 'le-palais',
        nameEn: 'Le Palais',
        nameZh: '頤宮',
        michelinUrlLocal: 'https://guide.michelin.com/tw/zh_TW/taipei-region/taipei/restaurant/le-palais',
      },
    ];

    const result = buildSlugCalibrationDiff(
      rests,
      {
        'yu-kapo-1198592': '彧割烹',
        'wok-by-o-bond': "Wok by O'BOND",
        'shin-yeh-taiwanese-signature': '欣葉鐘菜',
        'le-palais': '頤宮',
        'some-other-region-carousel': '外區推薦店',
      },
      {}
    );

    expect(result.newResolved.map((i) => [i.restaurant.id, i.officialName, i.isEnglishOfficial])).toEqual([
      ['yu-kapo', '彧割烹', false],
      ['wok', "Wok by O'BOND", true],
    ]);
    expect(result.diffs.map((i) => [i.restaurant.id, i.existingName, i.officialName])).toEqual([
      ['shinyeh', '欣葉・鐘菜', '欣葉鐘菜'],
    ]);
    expect(result.unchangedCount).toBe(1);
    expect(result.ignoredSlugs).toEqual(['some-other-region-carousel']);
  });

  it('filters Michelin listing page boilerplate in plain-text fallback mode', () => {
    const raw = `
臺灣: 1-48 共 434 個餐廳
可供訂位
頤宮
Taipei, 臺灣
$$$ · 粵菜
1
2
顯示更多
彧割烹
Taipei, 臺灣
$$$$ · 日本菜
`;
    expect(parseOfficialChineseListText(raw)).toEqual(['頤宮', '彧割烹']);
  });
});

