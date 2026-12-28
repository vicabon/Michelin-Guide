import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pinyin } from 'pinyin-pro';
import {
  distinctiveNameSimilarity,
  evaluateZhCandidate,
  gcj02ToWgs84,
  normalizePhoneKeys,
} from './zh-name-utils.mjs';

describe('GCJ-02 to WGS-84 & phone normalization', () => {
  it('converts Mainland China GCJ-02 coordinates (~500m offset) to accurate WGS-84', () => {
    const fixed = gcj02ToWgs84(39.911555, 116.461425);
    assert.ok(fixed.lat > 39.909 && fixed.lat < 39.9115);
    assert.ok(fixed.lng > 116.453 && fixed.lng < 116.458);

    const tw = gcj02ToWgs84(25.033932, 121.564467);
    assert.ok(Number.isFinite(tw.lat) && Number.isFinite(tw.lng));
  });

  it('normalizes TW, HK, and CN phone numbers consistently', () => {
    assert.deepEqual(
      normalizePhoneKeys('+886221819985', 'TW'),
      normalizePhoneKeys('(02) 2181-9985', 'TW')
    );
    assert.deepEqual(
      normalizePhoneKeys('+85221320066', 'HK'),
      normalizePhoneKeys('2132 0066', 'HK')
    );
    assert.deepEqual(
      normalizePhoneKeys('+861085962666', 'CN'),
      normalizePhoneKeys('010-85962666', 'CN')
    );
  });
});

describe('distinctiveNameSimilarity', () => {
  it('prevents generic culinary suffixes from inflating similarity', () => {
    assert.ok(distinctiveNameSimilarity('Eng Kee Noodle Shop', 'Tung Kee Noodle Shop') < 0.85);
    assert.equal(distinctiveNameSimilarity('Tim Ho Wan Dim Sum', 'Tim Ho Wan'), 1.0);
  });
});

describe('evaluateZhCandidate anti-hallucination rejections', () => {
  const lePalais = {
    nameEn: 'Le Palais',
    addressEn: '17F, Palais de Chine Hotel, Taipei',
    country: 'Taiwan Region',
    lat: 25.049163,
    lng: 121.516889,
    phone: '+886221819985',
    websiteUrl: '',
  };

  it('rejects corporate legal names and hotel names', () => {
    const corp = evaluateZhCandidate(
      lePalais,
      { zhName: '雲朗觀光股份有限公司', source: 'tw_tourism_7779', phone: '+886221819985' },
      pinyin
    );
    assert.equal(corp.accepted, false);
    assert.equal(corp.reason, 'corporate_legal');

    const hotel = evaluateZhCandidate(
      { ...lePalais, addressEn: 'Taipei' },
      { zhName: '君品酒店', source: 'osm_overpass', lat: 25.049163, lng: 121.516889 },
      pinyin
    );
    assert.equal(hotel.accepted, false);
    assert.equal(hotel.reason, 'hotel_or_mall_name');
  });

  it('rejects parent groups, SEO slogans, generic cuisines, and Latin+generic suffixes', () => {
    const cases = [
      {
        rest: { nameEn: 'BingSheng Mansion', country: 'Chinese Mainland', lat: 23.1, lng: 113.3, websiteUrl: 'https://bingsheng.example' },
        cand: { zhName: '炳胜饮食集团', source: 'official_website', website: 'https://bingsheng.example' },
        reason: 'corporate_group',
      },
      {
        rest: { nameEn: 'Meng Du Hui', country: 'Chinese Mainland', lat: 31.2, lng: 121.5, websiteUrl: 'https://mengdu.example' },
        cand: { zhName: '安徽梦都集团', source: 'official_website', website: 'https://mengdu.example' },
        reason: 'corporate_group',
      },
      {
        rest: { nameEn: 'de nuit', country: 'Taiwan Region', lat: 25.03, lng: 121.55, websiteUrl: 'https://denuit.example' },
        cand: { zhName: '台北米其林一星法式餐廳', source: 'official_website', website: 'https://denuit.example' },
        reason: 'seo_or_award_slogan',
      },
      {
        rest: { nameEn: 'Maison Lameloise', country: 'Chinese Mainland', lat: 31.23, lng: 121.5, websiteUrl: 'https://lameloise.example' },
        cand: { zhName: '法国米其林三星餐厅', source: 'official_website', website: 'https://lameloise.example' },
        reason: 'seo_or_award_slogan',
      },
      {
        rest: { nameEn: 'Farm House', country: 'Hong Kong SAR', lat: 22.3, lng: 114.17, websiteUrl: 'https://farmhouse.example' },
        cand: { zhName: '粵式酒樓', source: 'official_website', website: 'https://farmhouse.example' },
        reason: 'generic_cuisine_or_venue',
      },
      {
        rest: { nameEn: 'EMBERS', country: 'Taiwan Region', lat: 25.03, lng: 121.55, websiteUrl: 'https://embers.example' },
        cand: { zhName: 'EMBERS 餐廳', source: 'official_website', website: 'https://embers.example' },
        reason: 'latin_brand_with_generic_zh_suffix',
      },
    ];

    for (const tc of cases) {
      const res = evaluateZhCandidate(tc.rest, tc.cand, pinyin);
      assert.equal(res.accepted, false, `Expected rejection for ${tc.cand.zhName}`);
      assert.equal(res.reason, tc.reason, `Wrong reason for ${tc.cand.zhName}: ${res.reason}`);
    }
  });

  it('rejects unanchored official website titles and FEHD generic-suffix mismatches', () => {
    const cho = evaluateZhCandidate(
      { nameEn: 'Cho', country: 'Taiwan Region', lat: 22.6, lng: 120.3, websiteUrl: 'https://ssaw.example' },
      { zhName: 'S.S.A.W 春生夏 秋藏冬', source: 'official_website', website: 'https://ssaw.example', isJsonLd: false },
      pinyin
    );
    assert.equal(cho.accepted, false);

    const engKee = evaluateZhCandidate(
      { nameEn: 'Eng Kee Noodle Shop', addressEn: '12 Foo St, Central', country: 'Hong Kong SAR', lat: 22.28, lng: 114.15 },
      {
        zhName: '通記麵家',
        addressEn: '12 Foo St, Central',
        source: 'hk_fehd',
        enHintSim: 0.88,
        enHintStemSim: distinctiveNameSimilarity('Eng Kee Noodle Shop', 'Tung Kee Noodle Shop'),
      },
      pinyin
    );
    assert.equal(engKee.accepted, false);

    const firns = evaluateZhCandidate(
      { nameEn: 'FIRNS', country: 'Taiwan Region', lat: 24.15, lng: 120.66, websiteUrl: 'https://firns.example' },
      { zhName: 'FIRNS 台中法式餐廳', source: 'official_website', website: 'https://firns.example' },
      pinyin
    );
    assert.equal(firns.accepted, false);
    assert.equal(firns.reason, 'latin_brand_with_generic_zh_suffix');

    const lungKingWrongAddr = evaluateZhCandidate(
      { nameEn: 'Lung King Heen', addressEn: '4/F, Four Seasons Hotel, 8 Finance Street, Central', country: 'Hong Kong SAR', lat: 22.286, lng: 114.157 },
      {
        zhName: '璟瓏軒',
        addressEn: '99 Nathan Road, Tsim Sha Tsui',
        source: 'hk_fehd',
        enHintSim: 0.82,
        enHintStemSim: 0.82,
      },
      pinyin
    );
    assert.equal(lungKingWrongAddr.accepted, false);

    const taiWaiBar = evaluateZhCandidate(
      { nameEn: 'Tai Wai Dining Room', addressEn: '74 Chik Fuk Street, Tai Wai', country: 'Hong Kong SAR', lat: 22.375, lng: 114.178 },
      {
        zhName: '大圍酒吧',
        addressEn: '74 Chik Fuk Street, Tai Wai',
        source: 'hk_fehd',
        enHintSim: 0.72,
        enHintStemSim: 1.0,
      },
      pinyin
    );
    assert.equal(taiWaiBar.accepted, false);
    assert.equal(taiWaiBar.reason, 'bar_venue_mismatch');
  });
});

describe('evaluateZhCandidate acceptances across verified layers', () => {
  it('accepts Wikipedia inline-Latin and bipartite phonetic star matches', () => {
    const tairroir = evaluateZhCandidate(
      { nameEn: 'Taïrroir', country: 'Taiwan Region', lat: 25.08, lng: 121.55 },
      { zhName: '態芮', source: 'wikipedia', enHintMatch: true, enHintSim: 1.0 },
      pinyin
    );
    assert.equal(tairroir.accepted, true);
    assert.equal(tairroir.status, 'verified_official');

    const bipartite = evaluateZhCandidate(
      { nameEn: 'Lao Song Bian Shi Dian', country: 'Chinese Mainland', lat: 24.46, lng: 118.07 },
      { zhName: '劳松扁食店', source: 'wikipedia', enHintMatch: false },
      pinyin
    );
    assert.equal(bipartite.accepted, true);
    assert.equal(bipartite.status, 'verified_official');
  });

  it('accepts HK FEHD exact stem with address, Farm House, TW Tourism phone+colocated, OSM bilingual name:en, and OSM exact pinyin', () => {
    const fehd = evaluateZhCandidate(
      { nameEn: 'Spring Moon', addressEn: '1/F, 22 Salisbury Road, Tsim Sha Tsui', country: 'Hong Kong SAR', lat: 22.295, lng: 114.172 },
      {
        zhName: '嘉麟樓',
        addressEn: '1/F, 22 Salisbury Road, Tsim Sha Tsui',
        source: 'hk_fehd',
        enHintSim: 1.0,
        enHintStemSim: 1.0,
      },
      pinyin
    );
    assert.equal(fehd.accepted, true);
    assert.equal(fehd.status, 'verified_official');

    const farmHouse = evaluateZhCandidate(
      { nameEn: 'Farm House', addressEn: '423-425 Queen\'s Road West, Sai Ying Pun', country: 'Hong Kong SAR', lat: 22.286, lng: 114.136 },
      {
        zhName: '農圃飯店',
        addressEn: 'G/F, 423-425 Queen\'s Road West',
        source: 'hk_fehd',
        enHintSim: 0.92,
        enHintStemSim: 1.0,
      },
      pinyin
    );
    assert.equal(farmHouse.accepted, true);
    assert.equal(farmHouse.status, 'verified_official');

    const chiaI = evaluateZhCandidate(
      { nameEn: 'Chia I', country: 'Taiwan Region', lat: 25.05, lng: 121.52, phone: '+886225551234' },
      { zhName: '嘉邑海鮮小館', source: 'tw_tourism_7779', phone: '02-2555-1234', lat: 25.05001, lng: 121.52001 },
      pinyin
    );
    assert.equal(chiaI.accepted, true);
    assert.equal(chiaI.status, 'verified_official');
    assert.ok(chiaI.score >= 90);

    const osmBilingual = evaluateZhCandidate(
      { nameEn: 'Le Palais', country: 'Taiwan Region', lat: 25.049163, lng: 121.516889 },
      {
        zhName: '頤宮',
        source: 'osm_overpass',
        lat: 25.04935,
        lng: 121.51695,
        osmEnNameSim: 1.0,
        osmEnStemSim: 1.0,
      },
      pinyin
    );
    assert.equal(osmBilingual.accepted, true);
    assert.equal(osmBilingual.status, 'auto_high_conf');

    const osmPinyin = evaluateZhCandidate(
      { nameEn: 'Lao Song Bian Shi Dian', country: 'Chinese Mainland', lat: 24.46, lng: 118.07 },
      { zhName: '劳松扁食店', source: 'osm_overpass', lat: 24.4602, lng: 118.0701 },
      pinyin
    );
    assert.equal(osmPinyin.accepted, true);
    assert.equal(osmPinyin.status, 'auto_high_conf');
  });
});
