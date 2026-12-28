import { describe, expect, it } from 'vitest';
import { pinyin } from 'pinyin-pro';
import {
  computePhoneticScore,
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
