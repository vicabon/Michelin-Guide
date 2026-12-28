import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { translateCuisine, hasCuisineTranslation } from './cuisine-dictionary.mjs';
import { normalizeFacilityKey } from './facilities-dictionary.mjs';
import { gcj02ToWgs84, regionFromCountry } from './zh-name-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const CITIES_DIR = path.join(DATA_DIR, 'cities');
const GLOBAL_DIR = path.join(DATA_DIR, 'global');
const REGISTRY_PATH = path.join(ROOT, 'data', 'zh-name-registry.json');

const UPSTREAM_REPO = 'ngshiheng/michelin-my-maps';
const CSV_URL = `https://raw.githubusercontent.com/${UPSTREAM_REPO}/main/data/michelin_my_maps.csv`;
const COMMIT_API_URL = `https://api.github.com/repos/${UPSTREAM_REPO}/commits/main`;

const PRIORITY_CITIES = [
  {
    id: 'taipei',
    nameZh: '台北市',
    nameLocal: '台北 / 新北',
    nameEn: 'Taipei',
    countryLabel: 'Taiwan',
    localLang: 'zhTW',
    placesLang: 'zh-TW',
    michelinPrefix: 'tw/zh_TW',
    locations: ['Taipei, Taiwan', 'New Taipei, Taiwan'],
    center: { lat: 25.0478, lng: 121.5318 },
    zoom: 12,
    diningTip: '留意 10% 服務費、每人低消、90–120 分鐘限時、開瓶費，多數餐廳使用 inline 線上訂位；小吃名店常僅收現金。',
  },
  {
    id: 'kaohsiung',
    nameZh: '高雄市',
    nameLocal: '高雄',
    nameEn: 'Kaohsiung',
    countryLabel: 'Taiwan',
    localLang: 'zhTW',
    placesLang: 'zh-TW',
    michelinPrefix: 'tw/zh_TW',
    locations: ['Kaohsiung, Taiwan'],
    center: { lat: 22.6273, lng: 120.3014 },
    zoom: 12,
    diningTip: '高雄必比登與小吃佔比高，許多店家只收現金、無訂位需現場排隊，且常有「賣完提早打烊」或社群臨時公休。',
  },
  {
    id: 'seoul',
    nameZh: '首爾',
    nameLocal: '서울',
    nameEn: 'Seoul',
    countryLabel: 'South Korea',
    localLang: 'ko',
    placesLang: 'ko',
    michelinPrefix: 'kr/ko',
    locations: ['Seoul, South Korea'],
    center: { lat: 37.5519, lng: 126.9918 },
    zoom: 12,
    diningTip: '韓國在地口碑多在 Naver/CatchTable；訂位與候位留意 캐치테이블、브레이크타임(午休)、라스트오더(L.O.) 與 콜키지(開瓶費)。',
  },
  {
    id: 'busan',
    nameZh: '釜山',
    nameLocal: '부산',
    nameEn: 'Busan',
    countryLabel: 'South Korea',
    localLang: 'ko',
    placesLang: 'ko',
    michelinPrefix: 'kr/ko',
    locations: ['Busan, South Korea'],
    center: { lat: 35.1796, lng: 129.0756 },
    zoom: 12,
    diningTip: '釜山非星級名店多採 CatchTable Waiting / Tabling 現場取號，建議行前透過韓文檢索確認午休時段與公休日。',
  },
  {
    id: 'hong-kong',
    nameZh: '香港',
    nameLocal: '香港',
    nameEn: 'Hong Kong',
    countryLabel: 'Hong Kong SAR',
    localLang: 'zhHK',
    placesLang: 'zh-HK',
    michelinPrefix: 'hk/zh_HK',
    locations: ['Hong Kong, Hong Kong SAR'],
    center: { lat: 22.2855, lng: 114.1577 },
    zoom: 12,
    diningTip: '香港普遍另收加一服務費 (10%) 與茶芥／前菜費、切餅費；地道粉麵茶餐廳常只收現金或八達通。',
  },
  {
    id: 'singapore',
    nameZh: '新加坡',
    nameLocal: '新加坡',
    nameEn: 'Singapore',
    countryLabel: 'Singapore',
    localLang: 'zhCN',
    placesLang: 'zh-CN',
    michelinPrefix: 'sg/zh_CN',
    locations: ['Singapore'],
    center: { lat: 1.3048, lng: 103.8318 },
    zoom: 12,
    diningTip: '新加坡餐廳標價若為「++」代表另加 10% 服務費與 9% GST（實付約 +19.9%）；小販中心攤位多僅收現金或 PayNow。',
  },
];

const COUNTRY_LOCALE_MAP = {
  'Taiwan': { prefix: 'tw/zh_TW', lang: 'zhTW', zh: '臺灣' },
  'South Korea': { prefix: 'kr/ko', lang: 'ko', zh: '韓國' },
  'Hong Kong SAR': { prefix: 'hk/zh_HK', lang: 'zhHK', zh: '香港' },
  'Macau SAR': { prefix: 'mo/zh_HK', lang: 'zhHK', zh: '澳門' },
  'Singapore': { prefix: 'sg/zh_CN', lang: 'zhCN', zh: '新加坡' },
  'Japan': { prefix: 'jp/ja', lang: 'zhTW', zh: '日本' },
  'Chinese Mainland': { prefix: 'sg/zh_CN', lang: 'zhCN', zh: '中國大陸' },
  'Thailand': { prefix: 'th/th', lang: 'zhTW', zh: '泰國' },
  'Vietnam': { prefix: 'vn/vi', lang: 'zhTW', zh: '越南' },
  'France': { prefix: 'fr/fr', lang: 'zhTW', zh: '法國' },
  'Italy': { prefix: 'it/it', lang: 'zhTW', zh: '義大利' },
  'Spain': { prefix: 'es/es', lang: 'zhTW', zh: '西班牙' },
  'Germany': { prefix: 'de/de', lang: 'zhTW', zh: '德國' },
  'Netherlands': { prefix: 'nl/nl', lang: 'zhTW', zh: '荷蘭' },
  'Türkiye': { prefix: 'tr/tr', lang: 'zhTW', zh: '土耳其' },
  'Turkey': { prefix: 'tr/tr', lang: 'zhTW', zh: '土耳其' },
  'United Kingdom': { prefix: 'gb/en', lang: 'zhTW', zh: '英國' },
  'USA': { prefix: 'us/en', lang: 'zhTW', zh: '美國' },
  'Canada': { prefix: 'ca/en', lang: 'zhTW', zh: '加拿大' },
  'Switzerland': { prefix: 'ch/fr', lang: 'zhTW', zh: '瑞士' },
  'Belgium': { prefix: 'be/fr', lang: 'zhTW', zh: '比利時' },
  'Austria': { prefix: 'at/de', lang: 'zhTW', zh: '奧地利' },
  'Portugal': { prefix: 'pt/pt', lang: 'zhTW', zh: '葡萄牙' },
  'Denmark': { prefix: 'dk/en', lang: 'zhTW', zh: '丹麥' },
  'Sweden': { prefix: 'se/en', lang: 'zhTW', zh: '瑞典' },
  'Norway': { prefix: 'no/en', lang: 'zhTW', zh: '挪威' },
  'Finland': { prefix: 'fi/en', lang: 'zhTW', zh: '芬蘭' },
  'Iceland': { prefix: 'is/en', lang: 'zhTW', zh: '冰島' },
  'Ireland': { prefix: 'ie/en', lang: 'zhTW', zh: '愛爾蘭' },
  'Greece': { prefix: 'gr/en', lang: 'zhTW', zh: '希臘' },
  'Poland': { prefix: 'pl/en', lang: 'zhTW', zh: '波蘭' },
  'Hungary': { prefix: 'hu/en', lang: 'zhTW', zh: '匈牙利' },
  'Czech Republic': { prefix: 'cz/en', lang: 'zhTW', zh: '捷克' },
  'Czechia': { prefix: 'cz/en', lang: 'zhTW', zh: '捷克' },
  'Croatia': { prefix: 'hr/en', lang: 'zhTW', zh: '克羅埃西亞' },
  'Slovenia': { prefix: 'si/en', lang: 'zhTW', zh: '斯洛維尼亞' },
  'Serbia': { prefix: 'rs/en', lang: 'zhTW', zh: '塞爾維亞' },
  'Luxembourg': { prefix: 'lu/en', lang: 'zhTW', zh: '盧森堡' },
  'Malta': { prefix: 'mt/en', lang: 'zhTW', zh: '馬爾他' },
  'Estonia': { prefix: 'ee/en', lang: 'zhTW', zh: '愛沙尼亞' },
  'Latvia': { prefix: 'lv/en', lang: 'zhTW', zh: '拉脫維亞' },
  'Lithuania': { prefix: 'lt/en', lang: 'zhTW', zh: '立陶宛' },
  'Malaysia': { prefix: 'my/en', lang: 'zhTW', zh: '馬來西亞' },
  'Philippines': { prefix: 'ph/en', lang: 'zhTW', zh: '菲律賓' },
  'The Philippines': { prefix: 'ph/en', lang: 'zhTW', zh: '菲律賓' },
  'Australia': { prefix: 'au/en', lang: 'zhTW', zh: '澳洲' },
  'New Zealand': { prefix: 'nz/en', lang: 'zhTW', zh: '紐西蘭' },
  'Mexico': { prefix: 'mx/es', lang: 'zhTW', zh: '墨西哥' },
  'Brazil': { prefix: 'br/pt', lang: 'zhTW', zh: '巴西' },
  'Argentina': { prefix: 'ar/es', lang: 'zhTW', zh: '阿根廷' },
  'Dubai': { prefix: 'ae/en', lang: 'zhTW', zh: '杜拜' },
  'Abu Dhabi': { prefix: 'ae/en', lang: 'zhTW', zh: '阿布達比' },
  'Qatar': { prefix: 'qa/en', lang: 'zhTW', zh: '卡達' },
  'Saudi Arabia': { prefix: 'sa/en', lang: 'zhTW', zh: '沙烏地阿拉伯' },
  'Monaco': { prefix: 'fr/fr', lang: 'zhTW', zh: '摩納哥' },
  'Andorra': { prefix: 'es/es', lang: 'zhTW', zh: '安道爾' },
  'San Marino': { prefix: 'it/it', lang: 'zhTW', zh: '聖馬利諾' },
};

/**
 * RFC-4180 compliant CSV parser handling quoted commas, escaped double quotes (""),
 * CRLF/LF newlines, and embedded newlines inside quoted fields.
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        // Ignore CR before LF or standalone CR
        if (text[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r];
    if (vals.length < headers.length) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (vals[c] ?? '').trim();
    }
    out.push(obj);
  }
  return out;
}

function normalizeAward(raw) {
  const s = (raw || '').trim().toLowerCase();
  if (s === '3 stars') return '3-stars';
  if (s === '2 stars') return '2-stars';
  if (s === '1 star') return '1-star';
  if (s === 'bib gourmand') return 'bib-gourmand';
  return 'selected';
}

function normalizePrice(raw) {
  const p = (raw || '').trim();
  if (p === '$' || p === '$$' || p === '$$$' || p === '$$$$') return p;
  if (p.length >= 1 && p.length <= 4) {
    // Normalize non-USD currency repeat symbols (€€€, ££, ₩₩₩₩, ฿฿) to $ tier length
    return '$'.repeat(p.length);
  }
  return '';
}

function sanitizeHttpUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return '';
  } catch {
    return '';
  }
}

function buildLocalMichelinUrl(enUrl, country) {
  const cleanEn = sanitizeHttpUrl(enUrl);
  if (!cleanEn) return '';
  const meta = COUNTRY_LOCALE_MAP[country];
  const prefix = meta?.prefix || 'en';
  if (cleanEn.includes('https://guide.michelin.com/en/')) {
    return cleanEn.replace('https://guide.michelin.com/en/', `https://guide.michelin.com/${prefix}/`);
  }
  return cleanEn;
}

function deriveStableId(url, name, lat, lng) {
  if (url) {
    const match = url.match(/\/restaurant\/([^/?#]+)/i);
    if (match && match[1]) {
      try {
        const decoded = decodeURIComponent(match[1]);
        const slugPart = decoded.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
        if (slugPart.length >= 2) {
          const shortHash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 6);
          return `${slugPart.slice(0, 48)}-${shortHash}`;
        }
      } catch {
        // Fallback below
      }
    }
  }
  return `r-${crypto.createHash('sha1').update(`${name}|${lat}|${lng}`).digest('hex').slice(0, 12)}`;
}

function extractDishHints(description) {
  if (!description) return '';
  const sentences = description
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const re = /\b(signature|must-try|must try|specialt|standout|highlight|recommend|try the|don't miss|not to be missed|famous for|order the|star dish|favourite|favorite)\b/i;
  const matched = sentences.filter((s) => re.test(s));
  if (matched.length === 0) return '';
  return matched.slice(0, 2).join(' ').slice(0, 280);
}

function slugifyCountry(country) {
  return country
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'other';
}

function parseCountry(location) {
  const parts = (location || '').split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : 'Other';
}

function computeCounts(records) {
  const counts = {
    total: records.length,
    '3-stars': 0,
    '2-stars': 0,
    '1-star': 0,
    'bib-gourmand': 0,
    selected: 0,
    greenStar: 0,
  };
  for (const r of records) {
    counts[r.award] = (counts[r.award] || 0) + 1;
    if (r.greenStar) counts.greenStar += 1;
  }
  return counts;
}

const AWARD_SORT = {
  '3-stars': 0,
  '2-stars': 1,
  '1-star': 2,
  'bib-gourmand': 3,
  selected: 4,
};

async function fetchCsvWithRetry(url, attempts = 3) {
  let lastErr = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'michelin-guide-explorer-sync/1.0' },
        signal: AbortSignal.timeout(25000),
      });
      if (resp.ok) return resp;
      lastErr = new Error(`HTTP ${resp.status}`);
      if ((resp.status === 429 || resp.status >= 500) && i < attempts) {
        await new Promise((r) => setTimeout(r, 2000 * i));
        continue;
      }
      throw new Error(`Failed to fetch upstream CSV: HTTP ${resp.status}`);
    } catch (err) {
      lastErr = err;
      if (i < attempts) {
        await new Promise((r) => setTimeout(r, 2000 * i));
        continue;
      }
    }
  }
  throw new Error(`Failed to fetch upstream CSV after ${attempts} attempts: ${lastErr?.message || lastErr}`);
}

async function main() {
  console.log(`Fetching upstream dataset from ${CSV_URL} ...`);
  const [csvResp, commitResp] = await Promise.all([
    fetchCsvWithRetry(CSV_URL, 3),
    fetch(COMMIT_API_URL, {
      headers: {
        'User-Agent': 'michelin-guide-explorer-sync/1.0',
        Accept: 'application/vnd.github+json',
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
    }).catch(() => null),
  ]);

  const csvText = await csvResp.text();
  const rows = parseCsv(csvText);
  if (rows.length < 1000) {
    throw new Error(`Unexpectedly small CSV (${rows.length} rows). Aborting sync.`);
  }

  let upstreamCommitSha = '';
  let upstreamCommitDate = '';
  if (commitResp && commitResp.ok) {
    const commitJson = await commitResp.json().catch(() => null);
    upstreamCommitSha = commitJson?.sha ? String(commitJson.sha).slice(0, 7) : '';
    upstreamCommitDate = commitJson?.commit?.committer?.date || '';
  }

  // Validate required columns
  const requiredCols = [
    'Name', 'Address', 'Location', 'Price', 'Cuisine',
    'Longitude', 'Latitude', 'PhoneNumber', 'Url', 'WebsiteUrl',
    'Award', 'GreenStar', 'FacilitiesAndServices', 'Description',
  ];
  for (const col of requiredCols) {
    if (!(col in rows[0])) {
      throw new Error(`Upstream CSV schema changed! Missing column: ${col}`);
    }
  }

  const locationToCity = new Map();
  for (const city of PRIORITY_CITIES) {
    for (const loc of city.locations) {
      locationToCity.set(loc, city);
    }
  }

  let zhRegistry = { version: 1, updatedAt: '', entries: {} };
  try {
    const rawReg = await fs.readFile(REGISTRY_PATH, 'utf8');
    const parsedReg = JSON.parse(rawReg);
    if (parsedReg && typeof parsedReg.entries === 'object') zhRegistry = parsedReg;
  } catch {
    // Registry optional on initial bootstrap
  }
  const zhNameStats = {
    registryUpdatedAt: zhRegistry.updatedAt || '',
    totalTarget: 0,
    resolvedTotal: 0,
    unresolvedTotal: 0,
    byRegion: {
      TW: { total: 0, resolved: 0, needsReview: 0 },
      HK: { total: 0, resolved: 0, needsReview: 0 },
      CN: { total: 0, resolved: 0, needsReview: 0 },
    },
  };

  const cityBuckets = new Map(PRIORITY_CITIES.map((c) => [c.id, []]));
  const globalBuckets = new Map();
  const missingPriorityCuisines = new Set();
  const seenIds = new Set();

  for (const row of rows) {
    const rawLat = Number.parseFloat(row.Latitude);
    const rawLng = Number.parseFloat(row.Longitude);
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) continue;

    const normLocation = row.Location.replace(/,\s*Taiwan Region$/i, ', Taiwan').replace(/^Taiwan Region$/i, 'Taiwan');
    const normAddress = row.Address.replace(/,\s*Taiwan Region\b/gi, ', Taiwan').replace(/\bTaiwan Region$/i, 'Taiwan');
    const country = parseCountry(normLocation);
    // Upstream Mainland China coordinates are GCJ-02 (~500m offset); convert to WGS-84 for OSM/Wikidata/Leaflet accuracy
    const coords = country === 'Chinese Mainland' ? gcj02ToWgs84(rawLat, rawLng) : { lat: rawLat, lng: rawLng };
    const lat = coords.lat;
    const lng = coords.lng;

    const cityCfg = locationToCity.get(normLocation) || null;
    const countryMeta = COUNTRY_LOCALE_MAP[country];
    const localLang = cityCfg?.localLang || countryMeta?.lang || 'zhTW';

    const cuisinesEn = row.Cuisine
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    if (cityCfg) {
      for (const c of cuisinesEn) {
        if (!hasCuisineTranslation(c)) missingPriorityCuisines.add(c);
      }
    }

    const cuisinesLocal = cuisinesEn.map((c) => translateCuisine(c, localLang));
    const cuisinesZh = cuisinesEn.map((c) => translateCuisine(c, 'zhTW'));

    const facilities = row.FacilitiesAndServices
      .split(',')
      .map((f) => normalizeFacilityKey(f))
      .filter(Boolean);

    const cashOnly =
      facilities.includes('cash_only') || facilities.includes('credit_cards_not_accepted');

    let id = deriveStableId(row.Url, row.Name, rawLat, rawLng);
    if (seenIds.has(id)) {
      id = `${id}-${crypto.createHash('sha1').update(`${normAddress}|${row.PhoneNumber}`).digest('hex').slice(0, 4)}`;
    }
    seenIds.add(id);

    const subRegion =
      cityCfg?.id === 'taipei'
        ? normLocation.startsWith('New Taipei')
          ? 'new-taipei'
          : 'taipei'
        : undefined;

    const zhRegion = regionFromCountry(country);
    const zhEntry = zhRegistry.entries?.[id];
    const zhResolved =
      zhEntry &&
      ['locked_manual', 'verified_official', 'auto_high_conf'].includes(zhEntry.status) &&
      zhEntry.zhNameOfficial;

    if (zhRegion) {
      zhNameStats.totalTarget += 1;
      zhNameStats.byRegion[zhRegion].total += 1;
      if (zhResolved) {
        zhNameStats.resolvedTotal += 1;
        zhNameStats.byRegion[zhRegion].resolved += 1;
      } else {
        zhNameStats.unresolvedTotal += 1;
        if (zhEntry?.status === 'needs_review') {
          zhNameStats.byRegion[zhRegion].needsReview += 1;
        }
      }
    }

    const record = {
      id,
      nameEn: row.Name,
      addressEn: normAddress,
      location: normLocation,
      country,
      cityKey: cityCfg?.id || null,
      ...(subRegion ? { subRegion } : {}),
      award: normalizeAward(row.Award),
      greenStar: String(row.GreenStar).trim() === '1',
      price: normalizePrice(row.Price),
      priceRaw: row.Price,
      cuisinesEn,
      cuisinesLocal,
      cuisinesZh,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      phone: row.PhoneNumber,
      websiteUrl: sanitizeHttpUrl(row.WebsiteUrl),
      michelinUrlEn: sanitizeHttpUrl(row.Url),
      michelinUrlLocal: buildLocalMichelinUrl(row.Url, country),
      facilities,
      cashOnly,
      descriptionEn: row.Description,
      inspectorDishesHintEn: extractDishHints(row.Description),
      ...(zhResolved
        ? {
            nameZh: zhEntry.zhNameOfficial,
            ...(zhEntry.zhNameTw ? { nameZhTw: zhEntry.zhNameTw } : {}),
            ...(zhEntry.zhNameCn ? { nameZhCn: zhEntry.zhNameCn } : {}),
            ...(zhEntry.isEnglishOfficial ? { isEnglishOfficial: true } : {}),
            nameZhStatus: zhEntry.status,
            nameZhSource: zhEntry.source,
            nameZhConfidence: zhEntry.confidence,
          }
        : {}),
    };

    if (cityCfg) {
      cityBuckets.get(cityCfg.id).push(record);
    }

    const countrySlug = slugifyCountry(country);
    if (!globalBuckets.has(countrySlug)) {
      globalBuckets.set(countrySlug, {
        slug: countrySlug,
        name: country,
        nameZh: countryMeta?.zh || country,
        records: [],
        locations: new Set(),
      });
    }
    const gBucket = globalBuckets.get(countrySlug);
    gBucket.records.push(record);
    gBucket.locations.add(normLocation);
  }

  // Strict audits
  if (missingPriorityCuisines.size > 0) {
    console.error('Missing cuisine translations for priority cities:', [...missingPriorityCuisines].sort());
    process.exitCode = 1;
    throw new Error(`Missing ${missingPriorityCuisines.size} priority-city cuisine translation(s).`);
  }

  for (const city of PRIORITY_CITIES) {
    const count = cityBuckets.get(city.id).length;
    if (count === 0) {
      throw new Error(`Priority city "${city.id}" returned 0 records!`);
    }
  }

  // Recreate output directories cleanly
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  await fs.mkdir(CITIES_DIR, { recursive: true });
  await fs.mkdir(GLOBAL_DIR, { recursive: true });

  const sortRecords = (arr) =>
    arr.sort((a, b) => {
      const aw = AWARD_SORT[a.award] - AWARD_SORT[b.award];
      if (aw !== 0) return aw;
      if (a.greenStar !== b.greenStar) return a.greenStar ? -1 : 1;
      return a.nameEn.localeCompare(b.nameEn, 'en');
    });

  const citiesMeta = [];
  for (const city of PRIORITY_CITIES) {
    const records = sortRecords(cityBuckets.get(city.id));
    await fs.writeFile(
      path.join(CITIES_DIR, `${city.id}.json`),
      JSON.stringify(records),
      'utf8'
    );
    const counts = computeCounts(records);
    const subCounts =
      city.id === 'taipei'
        ? {
            taipei: records.filter((r) => r.subRegion === 'taipei').length,
            newTaipei: records.filter((r) => r.subRegion === 'new-taipei').length,
          }
        : undefined;
    citiesMeta.push({
      id: city.id,
      nameZh: city.nameZh,
      nameLocal: city.nameLocal,
      nameEn: city.nameEn,
      countryLabel: city.countryLabel,
      localLang: city.localLang,
      placesLang: city.placesLang,
      michelinPrefix: city.michelinPrefix,
      center: city.center,
      zoom: city.zoom,
      diningTip: city.diningTip,
      counts,
      ...(subCounts ? { subCounts } : {}),
    });
  }

  const globalCountriesMeta = [];
  for (const [, bucket] of globalBuckets.entries()) {
    sortRecords(bucket.records);
    await fs.writeFile(
      path.join(GLOBAL_DIR, `${bucket.slug}.json`),
      JSON.stringify(bucket.records),
      'utf8'
    );
    globalCountriesMeta.push({
      slug: bucket.slug,
      name: bucket.name,
      nameZh: bucket.nameZh,
      count: bucket.records.length,
      locations: [...bucket.locations].sort((a, b) => a.localeCompare(b, 'en')),
    });
  }
  globalCountriesMeta.sort((a, b) => b.count - a.count);

  const meta = {
    upstreamRepo: UPSTREAM_REPO,
    upstreamUrl: `https://github.com/${UPSTREAM_REPO}`,
    upstreamLicense: 'MIT',
    upstreamCommitSha,
    upstreamCommitDate,
    syncedAt: new Date().toISOString(),
    totalGlobal: seenIds.size,
    totalCountries: globalCountriesMeta.length,
    priorityCities: citiesMeta,
    globalCountries: globalCountriesMeta,
    zhNameStats,
  };

  await fs.writeFile(path.join(DATA_DIR, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  console.log('\n=== Michelin Sync Audit Complete ===');
  console.log(`Upstream: ${UPSTREAM_REPO} @ ${upstreamCommitSha || 'unknown'} (${upstreamCommitDate || 'unknown date'})`);
  console.log(`Global total: ${seenIds.size} restaurants across ${globalCountriesMeta.length} countries/territories`);
  console.log(
    `Official Chinese names (TW/HK/CN): ${zhNameStats.resolvedTotal}/${zhNameStats.totalTarget} (${((zhNameStats.resolvedTotal * 100) / Math.max(1, zhNameStats.totalTarget)).toFixed(1)}%)`
  );
  for (const c of citiesMeta) {
    const extra = c.subCounts ? ` [台北 ${c.subCounts.taipei} / 新北 ${c.subCounts.newTaipei}]` : '';
    console.log(
      `  • ${c.nameZh} (${c.id}): ${c.counts.total}${extra} | 3★:${c.counts['3-stars']} 2★:${c.counts['2-stars']} 1★:${c.counts['1-star']} Bib:${c.counts['bib-gourmand']} Sel:${c.counts.selected} 🌱:${c.counts.greenStar}`
    );
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
