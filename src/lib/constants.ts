import type { AwardTier, EvidenceConfidence, PriorityCityId } from '../types/michelin';

export const AWARD_META: Record<
  AwardTier,
  { label: string; shortLabel: string; stars: string; order: number; color: string; bg: string }
> = {
  '3-stars': {
    label: '米其林三星',
    shortLabel: '三星',
    stars: '⭐️⭐️⭐️',
    order: 0,
    color: '#8E1622',
    bg: '#FDECEF',
  },
  '2-stars': {
    label: '米其林二星',
    shortLabel: '二星',
    stars: '⭐️⭐️',
    order: 1,
    color: '#9A2532',
    bg: '#FCEEF0',
  },
  '1-star': {
    label: '米其林一星',
    shortLabel: '一星',
    stars: '⭐️',
    order: 2,
    color: '#B71C2B',
    bg: '#FCF2F3',
  },
  'bib-gourmand': {
    label: '必比登推薦',
    shortLabel: '必比登',
    stars: '必比登',
    order: 3,
    color: '#92400E',
    bg: '#FEF3E2',
  },
  selected: {
    label: '米其林入選',
    shortLabel: '入選',
    stars: '入選',
    order: 4,
    color: '#44403C',
    bg: '#EFEBE3',
  },
};

export const ALL_AWARD_TIERS: AwardTier[] = [
  '3-stars',
  '2-stars',
  '1-star',
  'bib-gourmand',
  'selected',
];

export const FACILITY_BADGE_META: Record<
  string,
  { label: string; severity: 'warning' | 'info' | 'perk' }
> = {
  cash_only: { label: '僅收現金', severity: 'warning' },
  credit_cards_not_accepted: { label: '不收信用卡', severity: 'warning' },
  bring_your_own_bottle: { label: '可自帶酒水', severity: 'info' },
  shoes_must_be_removed: { label: '須脫鞋入內', severity: 'warning' },
  counter_dining: { label: '吧台座位', severity: 'info' },
  interesting_wine_list: { label: '精選酒單', severity: 'perk' },
  notable_sake_list: { label: '特色清酒單', severity: 'perk' },
  wheelchair_access: { label: '無障礙通道', severity: 'info' },
  air_conditioning: { label: '冷氣', severity: 'info' },
  car_park: { label: '附停車場', severity: 'info' },
  valet_parking: { label: '代客泊車', severity: 'perk' },
  great_view: { label: '絕佳景觀', severity: 'perk' },
  terrace: { label: '戶外露台', severity: 'info' },
  garden_or_park: { label: '花園庭園', severity: 'perk' },
  brunch: { label: '早午餐', severity: 'info' },
  pets_allowed_everywhere: { label: '寵物友善', severity: 'info' },
  pets_outdoor_only: { label: '戶外可帶寵物', severity: 'info' },
  pets_not_allowed: { label: '禁帶寵物', severity: 'info' },
  only_service_animals: { label: '僅服務犬', severity: 'info' },
};

export const CONFIDENCE_META: Record<
  EvidenceConfidence,
  { label: string; tone: 'verified' | 'reported' | 'missing' | 'sample' }
> = {
  verified_official: { label: '官方／訂位頁確認', tone: 'verified' },
  reported_by_diners: { label: '近期食客回報', tone: 'reported' },
  not_found: { label: '查無公開資訊', tone: 'missing' },
  sample_preview: { label: '示範預覽資料', tone: 'sample' },
};

export const VERDICT_META: Record<
  'stable' | 'mixed' | 'declining' | 'insufficient_data',
  { label: string; tone: 'good' | 'warn' | 'bad' | 'muted' }
> = {
  stable: { label: '近期表現穩定', tone: 'good' },
  mixed: { label: '近期評價兩極', tone: 'warn' },
  declining: { label: '近期有退步／異動警訊', tone: 'bad' },
  insufficient_data: { label: '近 3 個月公開樣本不足', tone: 'muted' },
};

export interface CitySearchConfig {
  placesLang: string;
  localLangName: string;
  localKeywords: string[];
  taxNote: string;
}

export const PRIORITY_CITY_CONFIG: Record<PriorityCityId, CitySearchConfig> = {
  taipei: {
    placesLang: 'zh-TW',
    localLangName: '繁體中文',
    localKeywords: ['inline 訂位', '低消', '服務費 10%', '開瓶費', '用餐限時', '最後點餐', '取消規範', 'PTT OR Dcard OR 食記', '臨時公休'],
    taxNote: '台灣餐廳通常另加 10% 服務費；小吃與傳統麵攤多僅收現金且免服務費。',
  },
  kaohsiung: {
    placesLang: 'zh-TW',
    localLangName: '繁體中文',
    localKeywords: ['inline 訂位', '現場排隊', '低消', '開瓶費', '服務費', '賣完', '最後點餐', '公休', '食記'],
    taxNote: '高雄餐廳多以 10% 服務費計；必比登與街頭小吃常僅收現金、售完提早打烊。',
  },
  seoul: {
    placesLang: 'ko',
    localLangName: '韓文 (한국어)',
    localKeywords: ['캐치테이블', '예약', '브레이크타임', '라스트오더', '콜키지', '주차', '휴무', '최신 후기', '런치 디너 가격'],
    taxNote: '韓國價格多已含 VAT (10%)；星級餐廳通常須透過 CatchTable 預付訂金，取消扣款嚴格。',
  },
  busan: {
    placesLang: 'ko',
    localLangName: '韓文 (한국어)',
    localKeywords: ['캐치테이블', '테이블링', '웨이팅', '브레이크타임', '라스트오더', '콜키지', '휴무', '부산 맛집 후기'],
    taxNote: '韓國價格多已含 VAT；釜山排隊名店多採 CatchTable / Tabling 現場取號候位。',
  },
  'hong-kong': {
    placesLang: 'zh-HK',
    localLangName: '香港繁體中文',
    localKeywords: ['加一', '茶芥', '切餅費', '開瓶費', 'OpenRice', 'SevenRooms OR Chope OR inline', '八達通', '最低消費', '最後落單'],
    taxNote: '香港正餐廳普遍另收加一服務費 (10%) 與茶芥／前菜費；茶餐廳與粉麵店常只收現金或八達通。',
  },
  singapore: {
    placesLang: 'zh-CN',
    localLangName: '新加坡英文／簡體中文',
    localKeywords: ['++ service charge GST', 'corkage fee', 'minimum spend', 'Chope OR SevenRooms OR Oddle', 'last order', 'reservation deposit cancellation', 'PayNow cash only'],
    taxNote: '新加坡標價「++」＝另加 10% 服務費與 9% GST（實付約 +19.9%）；熟食中心攤位多僅收現金／PayNow。',
  },
};

export const COUNTRY_PLACES_LANG: Record<string, { placesLang: string; localLangName: string }> = {
  Taiwan: { placesLang: 'zh-TW', localLangName: '繁體中文' },
  'South Korea': { placesLang: 'ko', localLangName: '韓文' },
  'Hong Kong SAR': { placesLang: 'zh-HK', localLangName: '香港繁體中文' },
  'Macau SAR': { placesLang: 'zh-HK', localLangName: '繁體中文' },
  Singapore: { placesLang: 'zh-CN', localLangName: '簡體中文／英文' },
  Japan: { placesLang: 'ja', localLangName: '日文' },
  'Chinese Mainland': { placesLang: 'zh-CN', localLangName: '簡體中文' },
  Thailand: { placesLang: 'th', localLangName: '泰文' },
  Vietnam: { placesLang: 'vi', localLangName: '越南文' },
  France: { placesLang: 'fr', localLangName: '法文' },
  Italy: { placesLang: 'it', localLangName: '義大利文' },
  Spain: { placesLang: 'es', localLangName: '西班牙文' },
  Germany: { placesLang: 'de', localLangName: '德文' },
  Netherlands: { placesLang: 'nl', localLangName: '荷蘭文' },
  Denmark: { placesLang: 'da', localLangName: '丹麥文' },
  Sweden: { placesLang: 'sv', localLangName: '瑞典文' },
  Norway: { placesLang: 'no', localLangName: '挪威文' },
  Türkiye: { placesLang: 'tr', localLangName: '土耳其文' },
};

export const DEFAULT_GEMINI_MODEL = 'gemini-helium' as const;
export const GITHUB_ACTIONS_SYNC_URL =
  'https://github.com/vicabon/Michelin-Guide/actions/workflows/sync-and-deploy.yml';
export const UPSTREAM_REPO_URL = 'https://github.com/ngshiheng/michelin-my-maps';
export const AUDIT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const ZH_SOURCE_LABELS: Record<string, string> = {
  wikipedia: '維基百科星級列表',
  wikidata: 'Wikidata 開放資料庫',
  hk_fehd: '香港食環署牌照資料',
  tw_tourism_7779: '交通部觀光署開放資料',
  tw_tainan_open: '臺南觀光旅遊開放資料',
  osm_overpass: 'OpenStreetMap 開放圖資',
  official_website: '餐廳官方網站',
  brand_propagation: '同品牌分店繼承',
  bipartite_list_match: '官方公開名單配對（拼音）',
  bipartite_llm_closed_set: '官方公開名單配對（AI 閉集）',
  manual: '手動確認鎖定',
};
