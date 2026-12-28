import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import * as OpenCC from 'opencc-js';
import {
  BRANCH_SUFFIX_ZH_MAP,
  cleanCandidateZhName,
  computePhoneticScore,
  computeUpstreamHash,
  distinctiveNameSimilarity,
  evaluateZhCandidate,
  extractNormalizedHost,
  gcj02ToWgs84,
  hasCjk,
  haversineMeters,
  isCorporateOrNoiseName,
  isSharedOrBlockedHost,
  normalizeLatinText,
  normalizePhoneKeys,
  regionFromCountry,
  solveBipartiteMatching,
  splitBrandAndBranch,
  stringSimilarity,
} from './zh-name-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GLOBAL_DIR = path.join(ROOT, 'public', 'data', 'global');
const OUT_DIR = path.join(ROOT, 'data');
const REGISTRY_PATH = path.join(OUT_DIR, 'zh-name-registry.json');
const REVIEW_CSV_PATH = path.join(OUT_DIR, 'zh-name-review-queue.csv');

const UA = 'MichelinGuideExplorer/1.0 (https://github.com/vicabon/Michelin-Guide)';

const TARGET_FILES = [
  { region: 'TW', file: 'taiwan.json' },
  { region: 'HK', file: 'hong-kong-sar.json' },
  { region: 'CN', file: 'chinese-mainland.json' },
];

const OVERPASS_MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const FEHD_PAIRS = [
  {
    en: 'https://www.fehd.gov.hk/english/licensing/license/text/LP_Restaurants_EN.XML',
    tc: 'https://www.fehd.gov.hk/tc_chi/licensing/license/text/LP_Restaurants_TC.XML',
  },
  {
    en: 'https://www.fehd.gov.hk/english/licensing/license/text/LP_OtherFood_EN.XML',
    tc: 'https://www.fehd.gov.hk/tc_chi/licensing/license/text/LP_OtherFood_TC.XML',
  },
];

const TW_TOURISM_ZIP_URL =
  'https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Restaurant-json.zip';

const TW_TAINAN_SHOPS_URL = 'https://www.twtainan.net/data/shops_zh-tw.json';

// OpenCC converters (Node-only build step; browser bundle stays lean!)
const convCnToTw = OpenCC.Converter({ from: 'cn', to: 'tw' });
const convTwToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });
const convHkToTw = OpenCC.Converter({ from: 'hk', to: 'tw' });
const convHkToCn = OpenCC.Converter({ from: 'hk', to: 'cn' });

export function computeVariants(zhText, region) {
  const clean = String(zhText || '').trim();
  if (!clean) return { zhNameOfficial: '', zhNameTw: '', zhNameCn: '' };
  if (region === 'CN') {
    const cn = convTwToCn(clean);
    const tw = convCnToTw(cn);
    return { zhNameOfficial: cn, zhNameTw: tw, zhNameCn: cn };
  }
  if (region === 'HK') {
    const tc = convCnToTw(clean);
    return { zhNameOfficial: tc, zhNameTw: convHkToTw(tc), zhNameCn: convHkToCn(tc) };
  }
  const tw = convCnToTw(clean);
  return { zhNameOfficial: tw, zhNameTw: tw, zhNameCn: convTwToCn(tw) };
}

async function fetchWithRetry(url, init = {}, attempts = 3) {
  let lastErr = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const resp = await fetch(url, init);
      if (resp.ok) return resp;
      if ((resp.status === 429 || resp.status >= 500) && i < attempts) {
        lastErr = new Error(`HTTP ${resp.status}`);
        await sleep(1500 * i);
        continue;
      }
      return resp;
    } catch (err) {
      lastErr = err;
      if (i < attempts) {
        await sleep(1500 * i);
        continue;
      }
    }
  }
  throw lastErr || new Error('fetchWithRetry failed');
}

function parseArgs(argv) {
  const opts = {
    mode: 'incremental_open_only',
    region: 'ALL',
    skipOverpass: false,
    maxOverpassBatches: 70,
  };
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) opts.mode = arg.split('=')[1];
    else if (arg.startsWith('--region=')) opts.region = arg.split('=')[1].toUpperCase();
    else if (arg === '--skip-overpass') opts.skipOverpass = true;
    else if (arg.startsWith('--max-overpass-batches=')) {
      opts.maxOverpassBatches = Number.parseInt(arg.split('=')[1], 10) || 70;
    }
  }
  return opts;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stripWikitextCell(raw) {
  let s = String(raw || '');
  // Remove refs & html comments
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<ref[^>]*\/>/gi, '');
  s = s.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, ' ');
  s = s.replace(/''+/g, '');
  s = s.replace(/<small[^>]*>([\s\S]*?)<\/small>/gi, ' $1 ');
  s = s.replace(/<[^>]+>/g, '');

  // Handle {{link-en|display|enTarget}} / {{link-zh-yue|target|page|display}} / {{tsl|...}}
  let enHint = '';
  s = s.replace(/\{\{(?:link-[a-z-]+|tsl|ill)\s*\|([^{}]+)\}\}/gi, (_, body) => {
    const parts = body.split('|').map((p) => p.trim());
    if (parts.length >= 2 && /[A-Za-z]/.test(parts[1]) && !hasCjk(parts[1])) {
      enHint = parts[1];
    }
    return parts.length >= 3 ? parts[2] : parts[0];
  });
  // Handle {{lang-en|...}} / {{lang|en|...}}
  s = s.replace(/\{\{lang(?:-[a-z]+)?\s*\|([^{}]+)\}\}/gi, (_, body) => {
    const parts = body.split('|').map((p) => p.trim());
    return parts[parts.length - 1] || '';
  });
  // Strip remaining templates
  s = s.replace(/\{\{[^{}]*\}\}/g, '');

  // Capture first non-file/non-category/non-district wikilink target for langlinks lookup
  let wikiTitle = '';
  const linkMatches = s.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]+)?\]\]/g);
  for (const lm of linkMatches) {
    const target = lm[1].trim();
    if (!target) continue;
    if (/^(?:File|Image|Category|Special|Wikipedia|Help|檔案|分類|文件|分类):/i.test(target)) continue;
    if (/區_\(|(?:區|縣)$/.test(target)) continue;
    wikiTitle = target;
    break;
  }

  // Handle wikilinks [[Target|Display]] -> Display
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
  s = s.replace(/\[\[([^\]]+)\]\]/g, '$1');
  s = decodeHtmlEntities(s).replace(/\s+/g, ' ').trim();
  // Remove leading style attributes e.g. `style="..." | `
  s = s.replace(/^[^|]*\b(?:style|rowspan|colspan|align|bgcolor)\s*=[^|]*\|\s*/i, '').trim();
  return { text: s, enHint, wikiTitle };
}

function extractInlineLatinHint(rawName, existingEnHint) {
  let nameText = rawName;
  let enHint = existingEnHint || '';

  const parenEn = nameText.match(/[（(]([A-Za-z\u00C0-\u024F0-9&'.\-\s]{2,})[）)]/);
  if (parenEn) {
    if (!enHint) enHint = parenEn[1].trim();
    nameText = nameText.replace(parenEn[0], '').trim();
  }

  const inlineMatch = nameText.match(
    /^([\u4e00-\u9fff][^\s]*?(?:\s+[\u4e00-\u9fff][^\s]*?)*)\s+([A-Za-z\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F&'.\-\s]{1,})$/
  );
  if (inlineMatch) {
    if (!enHint) enHint = inlineMatch[2].trim();
    nameText = inlineMatch[1].trim();
  }

  return {
    nameText,
    enHint: enHint ? enHint.replace(/\([^)]*\)/g, '').trim() : '',
  };
}

function parseWikipediaStarTables(wikitext, config) {
  const entries = [];
  const lines = String(wikitext || '').split(/\n\|-/);
  for (const block of lines.slice(1)) {
    // Extract table cells
    const dataLines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('|') && !l.startsWith('|}'));
    if (dataLines.length === 0) continue;

    // Flatten cells separated by ||
    const rawCells = [];
    for (const dl of dataLines) {
      const stripped = dl.replace(/^\|\s*/, '');
      for (const c of stripped.split('||')) {
        rawCells.push(c.trim());
      }
    }
    if (rawCells.length < 3) continue;

    // Skip summary year/count rows (first cell is a 4-digit year)
    const first = stripWikitextCell(rawCells[0]);
    if (/^\d{4}$/.test(first.text)) continue;

    // Check HK vs Macau filter
    const second = stripWikitextCell(rawCells[1]);
    if (config.requireLocationKeyword) {
      if (!second.text.includes(config.requireLocationKeyword)) continue;
    }

    // Ignore non-restaurant header text or empty
    let nameText = first.text
      .replace(/\s*[（(][^（）()]*?(?:酒店|賓館|宾馆|飯店|中心|廣場|大廈|天地|大樓|樓)[^（）()]*[）)]\s*$/g, '')
      .trim();
    if (!nameText || nameText.length > 48) continue;
    if (!hasCjk(nameText)) continue;
    if (/^(餐廳|餐館|名稱|備註|店名|合計|總計|數量)$/.test(nameText)) continue;

    // Detect Taiwan city column if present or default config.cityHint
    const cityHint = config.cityHint || '';
    const joinedRest = rawCells.slice(1, 3).map((c) => stripWikitextCell(c).text).join(' ');

    const extracted = extractInlineLatinHint(nameText, first.enHint);
    nameText = extracted.nameText;

    // Clean regional formatting like "（長寧）" -> keep base too
    if (!hasCjk(nameText)) continue;
    entries.push({
      zhName: cleanCandidateZhName(nameText),
      enHint: extracted.enHint,
      wikiTitle: first.wikiTitle,
      region: config.region,
      cityHint,
      extraText: joinedRest,
    });
  }
  return entries;
}

function parseTaiwanWikipediaPage(wikitext) {
  const entries = [];
  let currentCity = '';
  const sections = String(wikitext || '').split(/\n(?===)/);
  for (const sec of sections) {
    const headingMatch = sec.match(/^={2,4}\s*([^=\n]+?)\s*={2,4}/);
    const heading = headingMatch ? headingMatch[1] : '';
    if (/臺北|台北/.test(heading)) currentCity = 'Taipei';
    else if (/臺中|台中/.test(heading)) currentCity = 'Taichung';
    else if (/臺南|台南/.test(heading)) currentCity = 'Tainan';
    else if (/高雄/.test(heading)) currentCity = 'Kaohsiung';
    else if (/新竹/.test(heading)) currentCity = 'Hsinchu';

    // Collect restaurant names from multi-line table rows
    const rows = sec.split(/\n\|-/);
    for (const block of rows.slice(1)) {
      const dataLines = block
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('|') && !l.startsWith('|}'));
      if (dataLines.length === 0) continue;

      const cells = [];
      for (const dl of dataLines) {
        const stripped = dl.replace(/^\|\s*/, '');
        for (const c of stripped.split('||')) {
          cells.push(c.trim());
        }
      }
      if (cells.length === 0) continue;

      const first = stripWikitextCell(cells[0]);
      if (/^\d{4}$/.test(first.text)) continue;

      let nameText = first.text
        .replace(/\s*[（(][^（）()]*?(?:酒店|飯店|百貨|大樓|101|微風|新光)[^（）()]*[）)]\s*$/g, '')
        .trim();
      const extracted = extractInlineLatinHint(nameText, first.enHint);
      nameText = extracted.nameText;
      if (/^(餐廳|名稱|三星|二星|一星|備註|年度|年份|菜系|菜式|城市)$/.test(nameText)) continue;
      if (nameText.length > 42) continue;

      // In TW star list, second cell holds district/city (e.g. [[大同區_(臺灣)|臺北市大同區]])
      const second = cells[1] ? stripWikitextCell(cells[1]).text : '';
      let city = currentCity;
      if (/臺北|台北/.test(second)) city = 'Taipei';
      else if (/新北/.test(second)) city = 'New Taipei';
      else if (/臺中|台中/.test(second)) city = 'Taichung';
      else if (/臺南|台南/.test(second)) city = 'Tainan';
      else if (/高雄/.test(second)) city = 'Kaohsiung';
      else if (/新竹/.test(second)) city = 'Hsinchu';

      if (!hasCjk(nameText)) {
        if (/[A-Za-z]/.test(nameText) && second && /區|市|縣|菜|料理|餐/.test(second + (cells[2] || ''))) {
          entries.push({
            zhName: nameText.trim(),
            enHint: nameText.trim(),
            wikiTitle: first.wikiTitle,
            region: 'TW',
            cityHint: city,
            extraText: second,
            isLatinOnly: true,
          });
        }
        continue;
      }

      entries.push({
        zhName: cleanCandidateZhName(nameText),
        enHint: extracted.enHint,
        wikiTitle: first.wikiTitle,
        region: 'TW',
        cityHint: city,
        extraText: second,
        isLatinOnly: false,
      });
    }
  }
  return entries;
}

function parseEnWikipediaStarPage(wikitext, cfg) {
  const entries = [];
  const lines = String(wikitext || '').split('\n');
  for (const rawLine of lines) {
    if (!/^!\s*scope\s*=\s*"?row"?\s*\|/i.test(rawLine.trim())) continue;
    let s = rawLine.replace(/^\s*!\s*scope\s*=\s*"?row"?\s*\|\s*/i, '');
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
    s = s.replace(/<ref[^>]*\/>/gi, '');
    s = s.replace(/''+/g, '');
    if (!hasCjk(s)) continue;

    // Extract {{Lang-zh|c=...|s=...|t=...}} / {{zh|...}}
    s = s.replace(/\{\{(?:Lang-zh|zh)\s*\|([^{}]+)\}\}/gi, (_, body) => {
      const params = body.split('|').map((p) => p.trim()).filter(Boolean);
      const prefOrder = cfg.region === 'CN' ? ['s', 'c', 't'] : ['t', 'c', 's'];
      for (const key of prefOrder) {
        const hit = params.find((p) => new RegExp(`^${key}\\s*=`, 'i').test(p));
        if (hit) {
          const val = hit.replace(/^[a-z-]+\s*=\s*/i, '').trim();
          if (hasCjk(val)) return ` (${val}) `;
        }
      }
      for (const p of params) {
        if (/^(?:labels|links|first|order)\s*=/i.test(p)) continue;
        const val = p.replace(/^[a-z-]+\s*=\s*/i, '').trim();
        if (hasCjk(val)) return ` (${val}) `;
      }
      return '';
    });

    // Extract {{lang|zh...|...}}
    s = s.replace(/\{\{lang\s*\|zh[^|]*\|([^{}|]+)(?:\|[^{}]*)?\}\}/gi, (_, body) => {
      return hasCjk(body) ? ` (${body.trim()}) ` : '';
    });

    // Strip remaining templates & unwrap wikilinks
    s = s.replace(/\{\{[^{}]*\}\}/g, '');
    s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
    s = s.replace(/\[\[([^\]]+)\]\]/g, '$1');
    s = decodeHtmlEntities(s).replace(/\s+at\s+.*$/i, '').replace(/\s+/g, ' ').trim();
    if (!hasCjk(s)) continue;

    const m = s.match(/^(.*?)\s*[（(]([^()（）]*[\u4e00-\u9fff][\s\S]*?)$/);
    if (!m) continue;
    const enRaw = m[1].trim().replace(/\s*\|\s*$/, '').trim();
    let zhPart = m[2].trim();
    if (!enRaw || !hasCjk(zhPart)) continue;

    // Handle slash-separated hints like "Tingchao Huayan / 听潮华宴"
    if (zhPart.includes('/')) {
      const slashCjk = zhPart.split('/').map((p) => p.trim()).find((p) => hasCjk(p));
      if (slashCjk) zhPart = slashCjk;
    }

    // Balance outer parentheses cleanly while preserving inner branch parens like 新长福(人民东路)
    while (zhPart.endsWith(')') || zhPart.endsWith('）')) {
      const openTotal = (zhPart.match(/[（(]/g) || []).length;
      const closeTotal = (zhPart.match(/[）)]/g) || []).length;
      if (closeTotal > openTotal) zhPart = zhPart.slice(0, -1).trim();
      else break;
    }
    // Fix Wikipedia missing closing paren like 成隆行蟹王府（黃浦
    const openTotal = (zhPart.match(/[（(]/g) || []).length;
    const closeTotal = (zhPart.match(/[）)]/g) || []).length;
    if (openTotal === closeTotal + 1 && /[（(][^）)]{1,12}$/.test(zhPart)) {
      zhPart = `${zhPart}）`;
    }
    zhPart = zhPart.replace(/\s*\(/g, '（').replace(/\)\s*/g, '）');
    zhPart = cleanCandidateZhName(zhPart);
    if (!hasCjk(zhPart)) continue;

    // Drop trailing parenthesized district/location inside enRaw when matching base
    const enSplit = splitBrandAndBranch(enRaw);
    entries.push({
      enRaw,
      enBase: enSplit.base,
      enBranch: enSplit.branch,
      zhName: zhPart,
      region: cfg.region,
      cityHints: cfg.cityHints || null,
    });
  }
  return entries;
}

async function runLayer1aEnWikipedia(unresolvedById, stats) {
  console.log('\n[Layer 1a-en] Fetching English Wikipedia Michelin star lists (9 pages)...');
  const pages = [
    { title: 'List of Michelin-starred restaurants in Taiwan', region: 'TW' },
    { title: 'List of Michelin-starred restaurants in Hong Kong and Macau', region: 'HK' },
    { title: 'List of Michelin-starred restaurants in Shanghai', region: 'CN', cityHints: ['Shanghai'] },
    { title: 'List of Michelin-starred restaurants in Beijing', region: 'CN', cityHints: ['Beijing'] },
    { title: 'List of Michelin-starred restaurants in Guangzhou and Shenzhen', region: 'CN', cityHints: ['Guangzhou', 'Shenzhen'] },
    { title: 'List of Michelin-starred restaurants in Chengdu', region: 'CN', cityHints: ['Chengdu'] },
    { title: 'List of Michelin-starred restaurants in Hangzhou', region: 'CN', cityHints: ['Hangzhou'] },
    { title: 'List of Michelin-starred restaurants in Fujian', region: 'CN', cityHints: ['Xiamen', 'Fuzhou', 'Quanzhou'] },
    { title: 'List of Michelin-starred restaurants in Hunan', region: 'CN', cityHints: ['Changsha'] },
  ];

  const titleParam = pages.map((p) => p.title).join('|');
  const url = `https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=revisions&rvprop=content&rvslots=main&format=json&titles=${encodeURIComponent(titleParam)}`;

  let enWikiEntries = [];
  try {
    const resp = await fetchWithRetry(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) }, 3);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const pageMap = new Map();
    for (const p of Object.values(json.query?.pages || {})) {
      if (p.revisions?.[0]?.slots?.main?.['*']) {
        pageMap.set(p.title, p.revisions[0].slots.main['*']);
      }
    }
    for (const cfg of pages) {
      const content = pageMap.get(cfg.title);
      if (!content) continue;
      const parsed = parseEnWikipediaStarPage(content, cfg);
      console.log(`  • enwiki ${cfg.title}: parsed ${parsed.length} rows`);
      enWikiEntries.push(...parsed);
    }
  } catch (err) {
    console.warn(`  ! en.wikipedia fetch skipped: ${err.message}`);
    return;
  }

  let hits = 0;
  const usedIdx = new Set();
  for (const rest of [...unresolvedById.values()]) {
    const region = regionFromCountry(rest.country);
    const restSplit = splitBrandAndBranch(rest.nameEn);
    let best = null;
    for (let i = 0; i < enWikiEntries.length; i++) {
      if (usedIdx.has(i)) continue;
      const we = enWikiEntries[i];
      if (we.region !== region) continue;
      if (we.cityHints && !we.cityHints.some((ch) => rest.location.toLowerCase().includes(ch.toLowerCase()))) {
        continue;
      }
      const sim = Math.max(
        stringSimilarity(we.enRaw, rest.nameEn),
        stringSimilarity(we.enBase, restSplit.base)
      );
      const stemSim = distinctiveNameSimilarity(we.enBase, rest.nameEn);
      if (sim < 0.88 || stemSim < 0.85) continue;
      const branchBonus =
        restSplit.branch && we.enBranch && stringSimilarity(restSplit.branch, we.enBranch) >= 0.85
          ? 0.05
          : restSplit.branch && we.zhName.includes('(')
            ? 0.01
            : 0;
      const rank = sim + branchBonus;
      if (!best || rank > best.rank) {
        best = { idx: i, we, sim, stemSim, rank };
      }
    }
    if (best) {
      const ev = evaluateZhCandidate(
        rest,
        {
          zhName: best.we.zhName,
          source: 'wikipedia',
          enHintMatch: true,
          enHintSim: best.sim,
          enHintStemSim: best.stemSim,
        },
        pinyin
      );
      if (ev.accepted) {
        usedIdx.add(best.idx);
        unresolvedById.delete(rest.id);
        stats.accept(rest, best.we.zhName, 'wikipedia', ev.status, ev.score, `enwiki; ${ev.evidence}`);
        hits++;
      }
    }
  }
  console.log(`  -> Layer 1a-en Wikipedia matched: ${hits}`);
}

async function runLayer1Wikipedia(unresolvedById, stats) {
  console.log('\n[Layer 1a-zh] Fetching Chinese Wikipedia Michelin star lists...');
  const pages = [
    { title: '臺灣米其林星級餐廳列表', region: 'TW', parser: 'tw' },
    { title: '香港澳門米芝蓮星級餐廳列表', region: 'HK', requireLocationKeyword: '香港' },
    { title: '上海米其林星級餐廳列表', region: 'CN', cityHint: 'Shanghai' },
    { title: '北京米其林星級餐廳列表', region: 'CN', cityHint: 'Beijing' },
    { title: '廣州米其林星級餐廳列表', region: 'CN', cityHint: 'Guangzhou' },
  ];

  const titleParam = pages.map((p) => p.title).join('|');
  const url = `https://zh.wikipedia.org/w/api.php?action=query&redirects=1&prop=revisions&rvprop=content&rvslots=main&format=json&titles=${encodeURIComponent(titleParam)}`;

  let wikiEntries = [];
  try {
    const resp = await fetchWithRetry(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }, 3);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const pageMap = new Map();
    for (const p of Object.values(json.query?.pages || {})) {
      if (p.revisions?.[0]?.slots?.main?.['*']) {
        pageMap.set(p.title, p.revisions[0].slots.main['*']);
      }
    }
    for (const cfg of pages) {
      const content = pageMap.get(cfg.title);
      if (!content) continue;
      const parsed =
        cfg.parser === 'tw'
          ? parseTaiwanWikipediaPage(content)
          : parseWikipediaStarTables(content, cfg);
      console.log(`  • ${cfg.title}: parsed ${parsed.length} rows`);
      wikiEntries.push(...parsed);
    }
  } catch (err) {
    console.warn(`  ! Wikipedia fetch skipped: ${err.message}`);
    return;
  }

  // Deduplicate wiki entries by (region, cityHint, zhName)
  const seen = new Set();
  wikiEntries = wikiEntries.filter((e) => {
    const k = `${e.region}|${e.cityHint}|${e.zhName}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Batch-query Wikipedia langlinks (zh -> en) for linked pages lacking an enHint
  const titlesToLookup = [
    ...new Set(wikiEntries.filter((e) => !e.enHint && e.wikiTitle).map((e) => e.wikiTitle)),
  ];
  let langlinkHits = 0;
  if (titlesToLookup.length > 0) {
    const titleToEn = new Map();
    for (let i = 0; i < titlesToLookup.length; i += 45) {
      const chunk = titlesToLookup.slice(i, i + 45);
      const llUrl = `https://zh.wikipedia.org/w/api.php?action=query&redirects=1&prop=langlinks&lllang=en&lllimit=500&format=json&titles=${encodeURIComponent(chunk.join('|'))}`;
      try {
        const resp = await fetchWithRetry(
          llUrl,
          {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(15000),
          },
          3
        );
        if (!resp.ok) continue;
        const json = await resp.json();
        const aliasMap = new Map();
        for (const n of json.query?.normalized || []) aliasMap.set(n.from, n.to);
        for (const rd of json.query?.redirects || []) aliasMap.set(rd.from, rd.to);
        const pageEn = new Map();
        for (const p of Object.values(json.query?.pages || {})) {
          const enTitle = p.langlinks?.[0]?.['*'];
          if (enTitle && p.title) {
            const cleanEn = enTitle
              .replace(/\s*\((?:restaurant|Hong Kong|Taiwan|Taipei|Shanghai|Beijing|Guangzhou|hotel|cafe|bakery|bar|food|dining|kitchen)[^)]*\)\s*$/i, '')
              .trim();
            if (cleanEn && /[A-Za-z]/.test(cleanEn)) {
              pageEn.set(p.title, cleanEn);
            }
          }
        }
        for (const orig of chunk) {
          let cur = orig;
          for (let hop = 0; hop < 4 && aliasMap.has(cur); hop++) {
            cur = aliasMap.get(cur);
          }
          if (pageEn.has(cur)) titleToEn.set(orig, pageEn.get(cur));
        }
      } catch {
        // Non-fatal langlinks chunk failure
      }
    }
    for (const e of wikiEntries) {
      if (!e.enHint && e.wikiTitle && titleToEn.has(e.wikiTitle)) {
        e.enHint = titleToEn.get(e.wikiTitle);
        langlinkHits++;
      }
    }
    console.log(`  • Wikipedia langlinks recovered ${langlinkHits} English hints from ${titlesToLookup.length} titles`);
  }

  // 1. Direct enHint exact/high-similarity match (any award level if exact hint + city matches)
  let hits = 0;
  const usedWiki = new Set();
  const candidatesList = [...unresolvedById.values()];
  for (const rest of candidatesList) {
    const region = regionFromCountry(rest.country);
    const restBase = splitBrandAndBranch(rest.nameEn).base;
    let bestMatch = null;
    for (let i = 0; i < wikiEntries.length; i++) {
      if (usedWiki.has(i)) continue;
      const we = wikiEntries[i];
      if (we.region !== region) continue;
      if (we.cityHint && !rest.location.toLowerCase().includes(we.cityHint.toLowerCase())) continue;
      if (!we.enHint) continue;
      const sim = stringSimilarity(we.enHint, restBase);
      const stemSim = distinctiveNameSimilarity(we.enHint, rest.nameEn);
      if (sim >= 0.9 && stemSim >= 0.85 && (!bestMatch || sim > bestMatch.sim)) {
        bestMatch = { idx: i, we, sim, stemSim };
      }
    }
    if (bestMatch) {
      const ev = evaluateZhCandidate(
        rest,
        {
          zhName: bestMatch.we.zhName,
          source: 'wikipedia',
          enHintMatch: true,
          enHintSim: bestMatch.sim,
          enHintStemSim: bestMatch.stemSim,
        },
        pinyin
      );
      if (ev.accepted) {
        usedWiki.add(bestMatch.idx);
        unresolvedById.delete(rest.id);
        stats.accept(rest, bestMatch.we.zhName, 'wikipedia', ev.status, ev.score, ev.evidence);
        hits++;
      }
    }
  }

  // 2. Scoped bipartite phonetic matching on starred restaurants per (region, cityHint)
  const remainingStarred = [...unresolvedById.values()].filter((r) => r.award.includes('star'));
  const groups = new Map();
  for (const r of remainingStarred) {
    const region = regionFromCountry(r.country);
    const cityKey =
      region === 'CN'
        ? r.location.split(',')[0].trim()
        : region === 'TW'
          ? r.location.split(',')[0].trim()
          : 'Hong Kong';
    const gk = `${region}|${cityKey}`;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(r);
  }

  for (const [gk, rests] of groups.entries()) {
    const [region, cityKey] = gk.split('|');
    const pool = wikiEntries
      .map((we, idx) => ({ we, idx }))
      .filter(({ we, idx }) => {
        if (usedWiki.has(idx) || we.region !== region) return false;
        if (region === 'CN' && we.cityHint) return cityKey.toLowerCase().includes(we.cityHint.toLowerCase());
        if (region === 'TW' && we.cityHint) return cityKey.toLowerCase().includes(we.cityHint.toLowerCase());
        return true;
      });
    if (pool.length === 0) continue;

    const weights = rests.map((r) =>
      pool.map(({ we }) => {
        const ph = computePhoneticScore(we.zhName, r.nameEn, pinyin);
        return ph.score >= 0.8 ? Math.round(ph.score * 1000) : 0;
      })
    );
    const pairs = solveBipartiteMatching(weights);
    for (const pair of pairs) {
      const r = rests[pair.row];
      const { we, idx } = pool[pair.col];
      const ev = evaluateZhCandidate(
        r,
        {
          zhName: we.zhName,
          source: 'wikipedia',
          enHintMatch: false,
        },
        pinyin
      );
      if (ev.accepted) {
        usedWiki.add(idx);
        unresolvedById.delete(r.id);
        stats.accept(r, we.zhName, 'wikipedia', ev.status, ev.score, `wiki_bipartite; ${ev.evidence}`);
        hits++;
      }
    }
  }

  console.log(`  -> Layer 1a Wikipedia matched: ${hits}`);

  // 3. Auto-tag Taiwan Latin-only official names confirmed on TW Wikipedia star list (e.g. JL Studio, logy, Mume, T+T)
  let latinTagged = 0;
  const twLatinPool = wikiEntries.filter((e) => e.region === 'TW' && e.isLatinOnly);
  for (const rest of [...unresolvedById.values()]) {
    if (regionFromCountry(rest.country) !== 'TW') continue;
    const restBase = splitBrandAndBranch(rest.nameEn).base;
    const hit = twLatinPool.find((we) => {
      if (we.cityHint && !rest.location.toLowerCase().includes(we.cityHint.toLowerCase())) return false;
      return stringSimilarity(we.enHint, restBase) >= 0.92;
    });
    if (hit) {
      unresolvedById.delete(rest.id);
      stats.accept(
        rest,
        rest.nameEn,
        'wikipedia',
        'verified_official',
        98,
        `tw_wiki_latin_official=${hit.enHint}`,
        true
      );
      latinTagged++;
    }
  }
  if (latinTagged > 0) {
    console.log(`  -> Layer 1a-zh tagged TW Latin-only official names: ${latinTagged}`);
  }

  return wikiEntries.filter((e) => !e.isLatinOnly && hasCjk(e.zhName));
}

async function runLayer1bWikidata(unresolvedById, stats) {
  console.log('\n[Layer 1b] Querying Wikidata SPARQL for TW/HK/CN restaurants...');
  const sparql = `
SELECT ?item ?enLabel ?zhTwLabel ?zhHkLabel ?zhCnLabel ?zhLabel ?coord ?website WHERE {
  VALUES ?country { wd:Q865 wd:Q8646 wd:Q148 }
  ?item wdt:P17 ?country ;
        wdt:P31/wdt:P279* wd:Q11707 ;
        wdt:P625 ?coord .
  OPTIONAL { ?item wdt:P856 ?website . }
  OPTIONAL { ?item rdfs:label ?enLabel . FILTER(LANG(?enLabel) = "en") }
  OPTIONAL { ?item rdfs:label ?zhTwLabel . FILTER(LANG(?zhTwLabel) = "zh-tw") }
  OPTIONAL { ?item rdfs:label ?zhHkLabel . FILTER(LANG(?zhHkLabel) = "zh-hk") }
  OPTIONAL { ?item rdfs:label ?zhCnLabel . FILTER(LANG(?zhCnLabel) = "zh-cn") }
  OPTIONAL { ?item rdfs:label ?zhLabel . FILTER(LANG(?zhLabel) = "zh") }
  FILTER(BOUND(?zhTwLabel) || BOUND(?zhHkLabel) || BOUND(?zhCnLabel) || BOUND(?zhLabel))
} LIMIT 3000`;

  let rows = [];
  try {
    const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const resp = await fetchWithRetry(
      url,
      {
        headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json' },
        signal: AbortSignal.timeout(20000),
      },
      3
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    rows = data.results?.bindings || [];
    console.log(`  • Wikidata returned ${rows.length} geotagged restaurants with zh labels`);
  } catch (err) {
    console.warn(`  ! Wikidata skipped (non-fatal): ${err.message}`);
    return;
  }

  // Bucket Wikidata rows by 0.01 deg grid
  const grid = new Map();
  for (const b of rows) {
    const point = b.coord?.value || '';
    const m = point.match(/Point\(([-\d.]+)\s+([-\d.]+)\)/);
    if (!m) continue;
    const lng = Number.parseFloat(m[1]);
    const lat = Number.parseFloat(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const rec = {
      lat,
      lng,
      enLabel: b.enLabel?.value || '',
      zhTw: b.zhTwLabel?.value || '',
      zhHk: b.zhHkLabel?.value || '',
      zhCn: b.zhCnLabel?.value || '',
      zh: b.zhLabel?.value || '',
      website: b.website?.value || '',
    };
    const key = `${Math.floor(lat * 100)},${Math.floor(lng * 100)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(rec);
  }

  let hits = 0;
  for (const rest of [...unresolvedById.values()]) {
    const region = regionFromCountry(rest.country);
    const gx = Math.floor(rest.lat * 100);
    const gy = Math.floor(rest.lng * 100);
    let best = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const w of bucket) {
          const dist = haversineMeters(rest.lat, rest.lng, w.lat, w.lng);
          if (dist > 450) continue;
          const zhName =
            region === 'CN'
              ? w.zhCn || w.zh || w.zhTw || w.zhHk
              : region === 'HK'
                ? w.zhHk || w.zhTw || w.zh || w.zhCn
                : w.zhTw || w.zhHk || w.zh || w.zhCn;
          if (!zhName || !hasCjk(zhName)) continue;
          const restBase = splitBrandAndBranch(rest.nameEn).base;
          const enHintSim = w.enLabel ? stringSimilarity(w.enLabel, restBase) : 0;
          const enHintStemSim = w.enLabel ? distinctiveNameSimilarity(w.enLabel, rest.nameEn) : 0;
          const ev = evaluateZhCandidate(
            rest,
            {
              zhName,
              lat: w.lat,
              lng: w.lng,
              website: w.website,
              source: 'wikidata',
              enHintSim,
              enHintStemSim,
            },
            pinyin
          );
          if (ev.accepted && (!best || ev.score > best.ev.score)) {
            best = { zhName, ev };
          } else if (ev.status === 'needs_review') {
            stats.recordCandidate(rest.id, zhName, 'wikidata', ev.score, ev.evidence);
          }
        }
      }
    }
    if (best) {
      unresolvedById.delete(rest.id);
      stats.accept(rest, best.zhName, 'wikidata', best.ev.status, best.ev.score, best.ev.evidence);
      hits++;
    }
  }
  console.log(`  -> Layer 1b Wikidata matched: ${hits}`);
}

function parseFehdXml(xmlText) {
  const map = new Map();
  const blocks = String(xmlText || '').match(/<LP>[\s\S]*?<\/LP>/g) || [];
  const grab = (blk, tag) => {
    const m = blk.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
    return m ? decodeHtmlEntities(m[1]).trim() : '';
  };
  for (const blk of blocks) {
    const licno = grab(blk, 'LICNO');
    if (!licno) continue;
    map.set(licno, {
      licno,
      ss: grab(blk, 'SS'),
      adr: grab(blk, 'ADR'),
      dist: grab(blk, 'DIST'),
    });
  }
  return map;
}

async function runLayer2aHkFehd(unresolvedById, stats) {
  const hkRests = [...unresolvedById.values()].filter((r) => regionFromCountry(r.country) === 'HK');
  if (hkRests.length === 0) return;

  console.log(`\n[Layer 2a] Fetching HK FEHD open licence XMLs for ${hkRests.length} HK restaurants...`);
  const joined = [];
  for (const pair of FEHD_PAIRS) {
    try {
      const [enResp, tcResp] = await Promise.all([
        fetchWithRetry(pair.en, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) }, 3),
        fetchWithRetry(pair.tc, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) }, 3),
      ]);
      if (!enResp.ok || !tcResp.ok) {
        console.warn(`  ! FEHD HTTP ${enResp.status}/${tcResp.status} for ${pair.en}`);
        continue;
      }
      const [enMap, tcMap] = [
        parseFehdXml(await enResp.text()),
        parseFehdXml(await tcResp.text()),
      ];
      for (const [licno, enRec] of enMap.entries()) {
        const tcRec = tcMap.get(licno);
        if (!tcRec || !tcRec.ss || !hasCjk(tcRec.ss)) continue;
        if (isCorporateOrNoiseName(tcRec.ss, enRec.ss)) continue;
        joined.push({
          licno,
          ssEn: enRec.ss,
          ssEnNorm: normalizeLatinText(splitBrandAndBranch(enRec.ss).base),
          ssTc: tcRec.ss,
          adrEn: enRec.adr,
          adrTc: tcRec.adr,
        });
      }
    } catch (err) {
      console.warn(`  ! FEHD fetch failed: ${err.message}`);
    }
  }
  console.log(`  • Joined ${joined.length} HK FEHD EN<->TC licences with valid Chinese shop signs`);

  // Clean trailing Chinese branch notes from FEHD signs only if needed; keep clean sign name
  let hits = 0;
  for (const rest of hkRests) {
    const restBaseNorm = normalizeLatinText(splitBrandAndBranch(rest.nameEn).base);
    if (!restBaseNorm || restBaseNorm.length < 3) continue;

    let best = null;
    for (const f of joined) {
      if (!f.ssEnNorm) continue;
      // Fast prefilter on length / first 2 chars overlap
      const sim = stringSimilarity(restBaseNorm, f.ssEnNorm);
      const enHintStemSim = distinctiveNameSimilarity(rest.nameEn, f.ssEn);
      if (sim < 0.7 && enHintStemSim < 0.72) continue;

      const ev = evaluateZhCandidate(
        rest,
        {
          zhName: cleanCandidateZhName(f.ssTc),
          addressEn: f.adrEn,
          source: 'hk_fehd',
          enHintSim: sim,
          enHintStemSim,
        },
        pinyin
      );
      if (ev.accepted && (!best || ev.score > best.ev.score || (ev.score === best.ev.score && sim > best.sim))) {
        best = { f, ev, sim };
      } else if (ev.status === 'needs_review') {
        stats.recordCandidate(rest.id, f.ssTc, 'hk_fehd', ev.score, ev.evidence);
      }
    }
    if (best) {
      unresolvedById.delete(rest.id);
      stats.accept(rest, best.f.ssTc, 'hk_fehd', best.ev.status, best.ev.score, `lic=${best.f.licno}; ${best.ev.evidence}`);
      hits++;
    }
  }
  console.log(`  -> Layer 2a HK FEHD matched: ${hits}`);
}

function isHotelAddress(addr) {
  return /\b(hotel|resort|palais de chine|mandarin oriental|four seasons|regent|grand hyatt|park hyatt|w taipei|shangri-la|sheraton|marriott|hilton|westin|okura|rosewood|capella|bellavita|department store|mall|breeze|shin kong|taipei 101)\b/i.test(
    String(addr || '')
  );
}

async function runLayer2bTwTourism(unresolvedById, stats, sharedPhoneKeys) {
  const twRests = [...unresolvedById.values()].filter((r) => regionFromCountry(r.country) === 'TW');
  if (twRests.length === 0) return;

  console.log(`\n[Layer 2b] Fetching TW Tourism #7779 JSON ZIP for ${twRests.length} TW restaurants...`);
  let items = [];
  const tmpZip = path.join(os.tmpdir(), `tw7779-${process.pid}-${Date.now()}.zip`);
  try {
    const resp = await fetchWithRetry(
      TW_TOURISM_ZIP_URL,
      {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(25000),
      },
      3
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    await fs.writeFile(tmpZip, Buffer.from(await resp.arrayBuffer()));
    const raw = execFileSync('unzip', ['-p', tmpZip, 'RestaurantList.json'], {
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
    });
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    items = Array.isArray(parsed.Restaurants) ? parsed.Restaurants : [];
    console.log(`  • Loaded ${items.length} TW Tourism restaurants`);
  } catch (err) {
    console.warn(`  ! TW Tourism #7779 fetch skipped: ${err.message}`);
    return;
  } finally {
    await fs.rm(tmpZip, { force: true }).catch(() => {});
  }

  const byPhone = new Map();
  const grid = new Map();
  for (const item of items) {
    const name = cleanCandidateZhName(item.RestaurantName);
    if (!name || !hasCjk(name)) continue;
    const lat = Number(item.PositionLat);
    const lng = Number(item.PositionLon);
    const tels = Array.isArray(item.Telephones) ? item.Telephones.map((t) => t.Tel).filter(Boolean) : [];
    const rec = {
      name,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      phone: tels.join(' / '),
      website: item.WebsiteURL || '',
    };
    for (const tel of tels) {
      for (const key of normalizePhoneKeys(tel, 'TW')) {
        if (!byPhone.has(key)) byPhone.set(key, []);
        byPhone.get(key).push(rec);
      }
    }
    if (rec.lat !== null && rec.lng !== null) {
      const gk = `${Math.floor(rec.lat * 100)},${Math.floor(rec.lng * 100)}`;
      if (!grid.has(gk)) grid.set(gk, []);
      grid.get(gk).push(rec);
    }
  }

  let hits = 0;
  for (const rest of twRests) {
    const cands = new Set();
    for (const pk of normalizePhoneKeys(rest.phone, 'TW')) {
      for (const rec of byPhone.get(pk) || []) cands.add(rec);
    }
    const gx = Math.floor(rest.lat * 100);
    const gy = Math.floor(rest.lng * 100);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const rec of grid.get(`${gx + dx},${gy + dy}`) || []) {
          if (haversineMeters(rest.lat, rest.lng, rec.lat, rec.lng) <= 250) {
            cands.add(rec);
          }
        }
      }
    }
    let best = null;
    const isHotel = isHotelAddress(rest.addressEn);
    const restPhones = normalizePhoneKeys(rest.phone, 'TW');
    const hasShared = restPhones.some((k) => sharedPhoneKeys.has(`TW:${k}`));
    for (const c of cands) {
      const ev = evaluateZhCandidate(
        rest,
        {
          zhName: c.name,
          phone: c.phone,
          website: c.website,
          lat: c.lat,
          lng: c.lng,
          source: 'tw_tourism_7779',
          isSharedPhone: hasShared,
          isHotelAddress: isHotel,
        },
        pinyin
      );
      if (ev.accepted && (!best || ev.score > best.ev.score)) {
        best = { c, ev };
      } else if (ev.status === 'needs_review') {
        stats.recordCandidate(rest.id, c.name, 'tw_tourism_7779', ev.score, ev.evidence);
      } else if (
        !hasShared &&
        !isHotel &&
        !hasCjk(c.name) &&
        c.phone &&
        normalizePhoneKeys(c.phone, 'TW').some((k) => restPhones.includes(k)) &&
        stringSimilarity(c.name, splitBrandAndBranch(rest.nameEn).base) >= 0.9 &&
        Number.isFinite(c.lat) &&
        Number.isFinite(c.lng) &&
        haversineMeters(rest.lat, rest.lng, c.lat, c.lng) <= 100
      ) {
        unresolvedById.delete(rest.id);
        stats.accept(
          rest,
          rest.nameEn,
          'tw_tourism_7779',
          'verified_official',
          95,
          `tw_tourism_latin_official; phone_match`,
          true
        );
        hits++;
        best = null;
        break;
      }
    }
    if (best) {
      unresolvedById.delete(rest.id);
      stats.accept(rest, best.c.name, 'tw_tourism_7779', best.ev.status, best.ev.score, best.ev.evidence);
      hits++;
    }
  }
  console.log(`  -> Layer 2b TW Tourism #7779 matched: ${hits}`);
}

async function runLayer2cTwTainanOpen(unresolvedById, stats, sharedPhoneKeys) {
  const tainanRests = [...unresolvedById.values()].filter(
    (r) => regionFromCountry(r.country) === 'TW' && r.location.startsWith('Tainan')
  );
  if (tainanRests.length === 0) return;

  console.log(`\n[Layer 2c] Fetching Tainan Travel shops_zh-tw.json for ${tainanRests.length} Tainan restaurants...`);
  let shops = [];
  try {
    const resp = await fetchWithRetry(
      TW_TAINAN_SHOPS_URL,
      { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) },
      3
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const parsed = await resp.json();
    shops = Array.isArray(parsed) ? parsed : [];
    console.log(`  • Loaded ${shops.length} Tainan Travel shops`);
  } catch (err) {
    console.warn(`  ! Tainan Travel JSON skipped (non-fatal): ${err.message}`);
    return;
  }

  const byPhone = new Map();
  const grid = new Map();
  for (const s of shops) {
    const name = cleanCandidateZhName(s.name);
    if (!name || !hasCjk(name)) continue;
    const lat = Number(s.lat);
    const lng = Number(s.long);
    const rec = {
      name,
      phone: s.tel || '',
      address: s.address || '',
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
    };
    for (const key of normalizePhoneKeys(rec.phone, 'TW')) {
      if (!byPhone.has(key)) byPhone.set(key, []);
      byPhone.get(key).push(rec);
    }
    if (rec.lat !== null && rec.lng !== null) {
      const gk = `${Math.floor(rec.lat * 100)},${Math.floor(rec.lng * 100)}`;
      if (!grid.has(gk)) grid.set(gk, []);
      grid.get(gk).push(rec);
    }
  }

  let hits = 0;
  for (const rest of tainanRests) {
    const cands = new Set();
    const restPhones = normalizePhoneKeys(rest.phone, 'TW');
    const hasShared = restPhones.some((k) => sharedPhoneKeys.has(`TW:${k}`));
    const isHotel = isHotelAddress(rest.addressEn);
    for (const pk of restPhones) {
      for (const rec of byPhone.get(pk) || []) cands.add(rec);
    }
    const gx = Math.floor(rest.lat * 100);
    const gy = Math.floor(rest.lng * 100);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const rec of grid.get(`${gx + dx},${gy + dy}`) || []) {
          if (haversineMeters(rest.lat, rest.lng, rec.lat, rec.lng) <= 150) cands.add(rec);
        }
      }
    }
    let best = null;
    for (const c of cands) {
      const ev = evaluateZhCandidate(
        rest,
        {
          zhName: c.name,
          phone: c.phone,
          lat: c.lat,
          lng: c.lng,
          source: 'tw_tainan_open',
          isSharedPhone: hasShared,
          isHotelAddress: isHotel,
        },
        pinyin
      );
      if (ev.accepted && (!best || ev.score > best.ev.score)) {
        best = { c, ev };
      } else if (ev.status === 'needs_review') {
        stats.recordCandidate(rest.id, c.name, 'tw_tainan_open', ev.score, ev.evidence);
      }
    }
    if (best) {
      unresolvedById.delete(rest.id);
      stats.accept(rest, best.c.name, 'tw_tainan_open', best.ev.status, best.ev.score, best.ev.evidence);
      hits++;
    }
  }
  console.log(`  -> Layer 2c Tainan Travel matched: ${hits}`);
}

async function queryOverpass(ql) {
  let lastErr = null;
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const resp = await fetch(mirror, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        lastErr = new Error(`${mirror} HTTP ${resp.status}`);
        if (resp.status === 429) await sleep(1500);
        continue;
      }
      return await resp.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All Overpass mirrors failed');
}

function splitBilingualOsmName(raw) {
  const s = String(raw || '').trim();
  if (!s) return { zh: '', en: '' };
  if (!hasCjk(s)) return { zh: '', en: /[A-Za-z]/.test(s) ? s : '' };
  // Trailing Latin: "頤宮 Le Palais" or "頤宮 (Le Palais)"
  const trail = s.match(/^([\u4e00-\u9fff][^\n]*?)\s*[（(]?\s*([A-Za-z\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F&'.\-\s]{1,})[）)]?\s*$/);
  if (trail && hasCjk(trail[1])) {
    return { zh: cleanCandidateZhName(trail[1]), en: trail[2].trim() };
  }
  // Leading Latin: "Le Palais 頤宮" or "Le Palais (頤宮)"
  const lead = s.match(/^([A-Za-z\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F&'.\-\s]{1,}?)\s*[（(]?\s*([\u4e00-\u9fff][^\n]*?)[）)]?\s*$/);
  if (lead && hasCjk(lead[2])) {
    return { zh: cleanCandidateZhName(lead[2]), en: lead[1].trim() };
  }
  return { zh: cleanCandidateZhName(s), en: '' };
}

function extractOsmNames(tags, region) {
  if (!tags) return { zhName: '', enName: '' };
  const orderedZh =
    region === 'CN'
      ? [tags['name:zh-Hans'], tags['name:zh-CN'], tags['name:zh'], tags.name]
      : region === 'HK'
        ? [tags['name:zh-HK'], tags['name:zh-Hant'], tags['name:zh'], tags.name]
        : [tags['name:zh-Hant'], tags['name:zh-TW'], tags['name:zh'], tags.name];

  let zhName = '';
  let fallbackEn = '';
  for (const v of orderedZh) {
    if (!v || !hasCjk(v)) continue;
    const sp = splitBilingualOsmName(v);
    if (sp.zh && hasCjk(sp.zh)) {
      zhName = sp.zh;
      if (sp.en && !fallbackEn) fallbackEn = sp.en;
      break;
    }
  }
  if (!fallbackEn && tags.name) {
    const spName = splitBilingualOsmName(tags.name);
    if (spName.en) fallbackEn = spName.en;
  }

  let enName = '';
  const orderedEn = [
    tags['name:en'],
    tags['int_name'],
    tags['alt_name:en'],
    tags['official_name:en'],
    tags['brand:en'],
  ];
  for (const v of orderedEn) {
    if (v && !hasCjk(v) && /[A-Za-z]/.test(v)) {
      enName = String(v).trim();
      break;
    }
  }
  if (!enName) enName = fallbackEn;

  return { zhName, enName };
}

function extractPrimaryHouseNumber(addr) {
  const s = String(addr || '').trim();
  const m = s.match(/(?:No\.?\s*)?(\d{1,5})(?:-\d{1,3})?\s*,?\s+(?:(?:Section|Lane|Alley|Floor|F)\b|[A-Za-z])/i);
  if (m) return m[1];
  const m2 = s.match(/\b(\d{1,5})\s+(?:[A-Za-z]+\s+){0,2}(?:Road|Street|Rd|St|Avenue|Boulevard)\b/i);
  return m2 ? m2[1] : '';
}

async function runLayer3OsmOverpass(unresolvedById, stats, maxBatches, sharedPhoneKeys) {
  const regionRank = { TW: 0, HK: 1, CN: 2 };
  const list = [...unresolvedById.values()].sort((a, b) => {
    const ra = regionFromCountry(a.country) || '';
    const rb = regionFromCountry(b.country) || '';
    if (ra !== rb) return (regionRank[ra] ?? 9) - (regionRank[rb] ?? 9);
    const la = Math.floor(a.lat * 20);
    const lb = Math.floor(b.lat * 20);
    if (la !== lb) return la - lb;
    return Math.floor(a.lng * 20) - Math.floor(b.lng * 20);
  });
  if (list.length === 0) return;

  const batchSize = 25;
  const totalBatches = Math.min(maxBatches, Math.ceil(list.length / batchSize));
  console.log(
    `\n[Layer 3] Querying OSM Overpass (${totalBatches} batches × ${batchSize}, max=${maxBatches}) for ${list.length} unresolved restaurants...`
  );

  let hits = 0;
  let consecutiveFailures = 0;
  for (let b = 0; b < totalBatches; b++) {
    const batch = list.slice(b * batchSize, (b + 1) * batchSize);
    const clauses = batch
      .map(
        (r) =>
          `nwr(around:150,${r.lat.toFixed(6)},${r.lng.toFixed(6)})["amenity"~"^(restaurant|fast_food|cafe|food_court|bar|pub|ice_cream)$"]["name"];` +
          `nwr(around:120,${r.lat.toFixed(6)},${r.lng.toFixed(6)})["shop"~"^(pastry|bakery|tea|deli|food|confectionery|ice_cream)$"]["name"];`
      )
      .join('');
    const ql = `[out:json][timeout:25];(${clauses});out center tags;`;

    let elements = [];
    try {
      const json = await queryOverpass(ql);
      elements = Array.isArray(json.elements) ? json.elements : [];
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures++;
      console.warn(`  ! Overpass batch ${b + 1}/${totalBatches} failed: ${err.message}`);
      if (consecutiveFailures >= 3) {
        console.warn('  ! Stopping Overpass after 3 consecutive failures (non-fatal).');
        break;
      }
      await sleep(2000);
      continue;
    }

    for (const rest of batch) {
      const region = regionFromCountry(rest.country);
      const restBase = splitBrandAndBranch(rest.nameEn).base;
      const restPhones = normalizePhoneKeys(rest.phone, region);
      const hasShared = restPhones.some((k) => sharedPhoneKeys.has(`${region}:${k}`));
      const isHotel = isHotelAddress(rest.addressEn);
      const restHouseNum = extractPrimaryHouseNumber(rest.addressEn);
      let best = null;
      for (const el of elements) {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) continue;
        const dist = haversineMeters(rest.lat, rest.lng, elLat, elLng);
        if (dist > 200) continue;

        const { zhName, enName } = extractOsmNames(el.tags, region);
        if (!zhName) continue;
        const phone = el.tags?.phone || el.tags?.['contact:phone'] || '';
        const website = el.tags?.website || el.tags?.['contact:website'] || '';
        const osmEnNameSim = enName ? stringSimilarity(enName, restBase) : 0;
        const osmEnStemSim = enName ? distinctiveNameSimilarity(enName, rest.nameEn) : 0;
        const osmHouseNum = String(el.tags?.['addr:housenumber'] || '').trim().replace(/[^0-9]/g, '');
        const houseNumberMatch = Boolean(restHouseNum && osmHouseNum && restHouseNum === osmHouseNum);
        const ev = evaluateZhCandidate(
          rest,
          {
            zhName,
            lat: elLat,
            lng: elLng,
            phone,
            website,
            source: 'osm_overpass',
            osmEnNameSim,
            osmEnStemSim,
            houseNumberMatch,
            isSharedPhone: hasShared,
            isHotelAddress: isHotel,
          },
          pinyin
        );
        if (ev.accepted && (!best || ev.score > best.ev.score)) {
          best = { zhName, ev };
        } else if (ev.status === 'needs_review') {
          stats.recordCandidate(rest.id, zhName, 'osm_overpass', ev.score, ev.evidence);
        }
      }
      if (best) {
        unresolvedById.delete(rest.id);
        stats.accept(rest, best.zhName, 'osm_overpass', best.ev.status, best.ev.score, best.ev.evidence);
        hits++;
      }
    }

    if ((b + 1) % 5 === 0 || b + 1 === totalBatches) {
      console.log(`  • Overpass progress: batch ${b + 1}/${totalBatches}, hits so far=${hits}`);
    }
    if (b + 1 < totalBatches) await sleep(1500);
  }
  console.log(`  -> Layer 3 OSM Overpass matched: ${hits}`);
}

const SITE_BOILERPLATE_RE =
  /(官方網站|官方网站|官網|官网|首頁|首页|線上訂位|在线订位|預約訂位|預約|预约|菜單|菜单|訂餐|订餐|外賣|外卖|地址|電話|电话|評價|评价|分店|台北店|高雄店|台中店|台南店|香港店|上海店|北京店|深圳店|廣州店|官方|Official Website|Official Site|Home|Menu|Reservation|Reservations|Book Now|Taiwan|Taipei|Kaohsiung|Hong Kong|Shanghai|Beijing|China)/gi;

function extractZhFromHtml(html, restaurantNameEn) {
  const cands = [];

  // 1. JSON-LD Restaurant / FoodEstablishment
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const data = JSON.parse(m[1].trim());
      const items = Array.isArray(data)
        ? data
        : Array.isArray(data?.['@graph'])
          ? data['@graph']
          : [data];
      for (const node of items) {
        const types = Array.isArray(node?.['@type']) ? node['@type'] : [node?.['@type']];
        if (types.some((t) => /Restaurant|FoodEstablishment|Bakery|CafeOrCoffeeShop/i.test(String(t)))) {
          if (typeof node.name === 'string' && hasCjk(node.name)) {
            cands.push({ raw: node.name, isJsonLd: true, hasRestaurantWord: true });
          }
        }
      }
    } catch {
      // ignore malformed json-ld
    }
  }

  // 2. og:site_name, og:title, <title>
  const metaPatterns = [
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i,
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
    /<title[^>]*>([\s\S]*?)<\/title>/i,
  ];
  for (const re of metaPatterns) {
    const m = html.match(re);
    if (m && m[1]) {
      const hasRestWord = /餐廳|餐厅|餐館|餐馆|料理|酒樓|酒楼|酒家|菜館|菜馆|小館|小馆|牛肉麵|牛肉面|油飯|油饭|食府|鮨|燒肉|烧肉|火鍋|火锅/.test(m[1]);
      cands.push({ raw: decodeHtmlEntities(m[1]), isJsonLd: false, hasRestaurantWord: hasRestWord });
    }
  }

  const results = [];
  for (const c of cands) {
    if (!hasCjk(c.raw)) continue;
    const segments = c.raw
      .split(/\s*[|｜\-–—·•:]\s*/)
      .map((s) => s.replace(SITE_BOILERPLATE_RE, '').trim())
      .map((s) => s.replace(/[（(][^）)]*[）)]\s*$/g, (m) => (hasCjk(m) ? m : '')).trim())
      .filter((s) => hasCjk(s) && s.length >= 2 && s.length <= 36);
    for (const seg of segments) {
      // Strip English suffix attached cleanly if CJK is primary (e.g. "頤宮 Le Palais" -> "頤宮")
      const zhPrimary = seg.replace(/\s+[A-Za-z][A-Za-z0-9&'.\-\s]*$/, '').trim();
      let chosen = zhPrimary && hasCjk(zhPrimary) ? zhPrimary : seg;
      const strippedCatering = chosen.replace(/(?:餐飲|餐饮)$/, '').trim();
      if (strippedCatering !== chosen && (strippedCatering.match(/[\u4e00-\u9fff]/g) || []).length >= 2) {
        chosen = strippedCatering;
      }
      if (!isCorporateOrNoiseName(chosen, restaurantNameEn)) {
        results.push({ zhName: chosen, isJsonLd: c.isJsonLd, hasRestaurantWord: c.hasRestaurantWord });
      }
    }
  }
  return results;
}

async function fetchHtmlHead(url) {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; MichelinGuideExplorer/1.0)',
      'Accept-Language': 'zh-TW,zh-HK,zh-CN;q=0.9,en;q=0.5',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const ct = resp.headers.get('content-type') || '';
  if (!/text\/html|xhtml/i.test(ct)) throw new Error(`Non-HTML ${ct}`);

  // Cap read to 150 KB
  const reader = resp.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  while (total < 150 * 1024) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const buf = Buffer.concat(chunks);
  return buf.toString('utf8');
}

async function runLayer4OfficialWebsites(unresolvedById, stats, wikiPool = []) {
  const withWeb = [...unresolvedById.values()].filter((r) => {
    const host = extractNormalizedHost(r.websiteUrl);
    return host && !isSharedOrBlockedHost(host);
  });
  if (withWeb.length === 0) return;

  console.log(`\n[Layer 4] Inspecting ${withWeb.length} own restaurant websites (non-hotel, non-social)...`);
  let hits = 0;
  let cursor = 0;
  const concurrency = 6;

  async function worker() {
    while (cursor < withWeb.length) {
      const rest = withWeb[cursor++];
      const region = regionFromCountry(rest.country);
      const cityKey = rest.location.split(',')[0].trim().toLowerCase();
      try {
        let html = await fetchHtmlHead(rest.websiteUrl);
        let cands = html ? extractZhFromHtml(html, rest.nameEn) : [];
        // Fallback: if URL points to an /en or /EN_index page and yielded no Chinese name, try origin root /
        if (cands.length === 0 && /\/(?:en(?:[_-][a-z]+)?|en_index\.html)(?:\/|$)/i.test(rest.websiteUrl)) {
          try {
            const originRoot = new URL(rest.websiteUrl).origin + '/';
            if (originRoot !== rest.websiteUrl) {
              html = await fetchHtmlHead(originRoot);
              if (html) cands = extractZhFromHtml(html, rest.nameEn);
            }
          } catch {
            // Non-fatal fallback
          }
        }
        if (cands.length === 0) continue;

        let best = null;
        for (const c of cands) {
          const crossLayerMatch =
            wikiPool.length > 0 &&
            wikiPool.some(
              (we) =>
                we.region === region &&
                (!we.cityHint || cityKey.includes(we.cityHint.toLowerCase())) &&
                (we.zhName === c.zhName ||
                  (c.zhName.length >= 2 && we.zhName.length >= 2 && c.zhName.includes(we.zhName)))
            );
          const ev = evaluateZhCandidate(
            rest,
            {
              zhName: c.zhName,
              website: rest.websiteUrl,
              source: 'official_website',
              isJsonLd: c.isJsonLd,
              hasRestaurantWord: c.hasRestaurantWord,
              crossLayerMatch,
            },
            pinyin
          );
          if (ev.accepted && (!best || ev.score > best.ev.score)) {
            best = { zhName: c.zhName, ev };
          } else if (ev.status === 'needs_review') {
            stats.recordCandidate(rest.id, c.zhName, 'official_website', ev.score, ev.evidence);
          }
        }
        if (best) {
          unresolvedById.delete(rest.id);
          stats.accept(rest, best.zhName, 'official_website', best.ev.status, best.ev.score, best.ev.evidence);
          hits++;
        }
      } catch {
        // Non-fatal per site
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(`  -> Layer 4 official websites matched: ${hits}`);
}

function runLayer5BrandPropagation(allTargets, registryEntries, unresolvedById, stats) {
  console.log('\n[Layer 5] Running verified base-brand propagation...');
  const brandMap = new Map();
  for (const r of allTargets) {
    const entry = registryEntries[r.id];
    if (!entry || !hasCjk(entry.zhNameOfficial)) continue;
    if (!['locked_manual', 'verified_official', 'auto_high_conf'].includes(entry.status)) continue;
    const baseEn = splitBrandAndBranch(r.nameEn).base.toLowerCase();
    const baseZh = splitBrandAndBranch(entry.zhNameOfficial).base;
    if (baseEn.length < 3 || !hasCjk(baseZh)) continue;
    if (!brandMap.has(baseEn)) {
      brandMap.set(baseEn, { zhBase: baseZh, sourceRegion: entry.region });
    }
  }

  let hits = 0;
  for (const rest of [...unresolvedById.values()]) {
    const { base, branch } = splitBrandAndBranch(rest.nameEn);
    const known = brandMap.get(base.toLowerCase());
    if (!known) continue;
    const region = regionFromCountry(rest.country);
    const localBase =
      region === 'CN' ? convTwToCn(known.zhBase) : convCnToTw(known.zhBase);
    let branchZh = '';
    if (branch) {
      const bKey = branch.toLowerCase().trim();
      branchZh = BRANCH_SUFFIX_ZH_MAP[bKey] || '';
      if (region === 'CN' && hasCjk(branchZh)) branchZh = convTwToCn(branchZh);
    }
    const finalName = branchZh ? `${localBase}（${branchZh}）` : localBase;
    unresolvedById.delete(rest.id);
    stats.accept(
      rest,
      finalName,
      'brand_propagation',
      'auto_high_conf',
      86,
      `inherited_from_brand=${base}`
    );
    hits++;
  }
  console.log(`  -> Layer 5 brand propagation matched: ${hits}`);
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  console.log(`=== Official Chinese Name Sync (mode=${opts.mode}, region=${opts.region}) ===`);

  const allTargets = [];
  for (const t of TARGET_FILES) {
    if (opts.region !== 'ALL' && opts.region !== t.region) continue;
    const p = path.join(GLOBAL_DIR, t.file);
    try {
      const list = JSON.parse(await fs.readFile(p, 'utf8'));
      for (const rec of list) {
        allTargets.push(rec);
      }
    } catch {
      throw new Error(
        `Missing ${p}. Please run "npm run sync:data" first to generate public/data/global/ shards.`
      );
    }
  }
  console.log(`Loaded ${allTargets.length} target restaurants across TW / HK / CN.`);

  await fs.mkdir(OUT_DIR, { recursive: true });
  let registry = { version: 1, updatedAt: new Date().toISOString(), entries: {} };
  try {
    const raw = await fs.readFile(REGISTRY_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.entries === 'object') {
      registry = parsed;
    }
  } catch {
    // Fresh registry
  }

  // Build region-scoped shared phone index (e.g. hotel switchboards shared across multiple Michelin restaurants)
  const phoneFreq = new Map();
  for (const r of allTargets) {
    const reg = regionFromCountry(r.country);
    if (!reg) continue;
    for (const pk of normalizePhoneKeys(r.phone, reg)) {
      const k = `${reg}:${pk}`;
      phoneFreq.set(k, (phoneFreq.get(k) || 0) + 1);
    }
  }
  const sharedPhoneKeys = new Set();
  for (const [k, cnt] of phoneFreq.entries()) {
    if (cnt > 1) sharedPhoneKeys.add(k);
  }
  console.log(`Detected ${sharedPhoneKeys.size} shared switchboard phone number(s) across TW/HK/CN.`);

  const nowIso = new Date().toISOString();
  const unresolvedById = new Map();
  const bestCandidateById = new Map();
  const acceptedBySource = {};
  let skippedLockedOrVerified = 0;

  for (const rest of allTargets) {
    const hash = computeUpstreamHash(rest);
    const existing = registry.entries[rest.id];
    // Repair previously split CJK radical (e.g. 阿城我鳥肉 -> 阿城鵝肉) in-place
    if (existing && typeof existing.zhNameOfficial === 'string' && existing.zhNameOfficial.includes('我鳥')) {
      const region = regionFromCountry(rest.country);
      const variants = computeVariants(cleanCandidateZhName(existing.zhNameOfficial), region);
      existing.zhNameOfficial = variants.zhNameOfficial;
      existing.zhNameTw = variants.zhNameTw;
      existing.zhNameCn = variants.zhNameCn;
    }
    // Remove known hotel shared-phone false match so it gets cleanly re-evaluated
    if (
      existing &&
      existing.status !== 'locked_manual' &&
      existing.source === 'osm_overpass' &&
      normalizePhoneKeys(rest.phone, regionFromCountry(rest.country)).some((pk) =>
        sharedPhoneKeys.has(`${regionFromCountry(rest.country)}:${pk}`)
      ) &&
      String(existing.evidence || '').includes('phone_match') &&
      !String(existing.evidence || '').includes('osm_en_tag') &&
      !String(existing.evidence || '').includes('phonetic')
    ) {
      delete registry.entries[rest.id];
      unresolvedById.set(rest.id, rest);
      continue;
    }
    const isResolved =
      existing && ['locked_manual', 'verified_official', 'auto_high_conf'].includes(existing.status);

    if (existing?.status === 'locked_manual') {
      skippedLockedOrVerified++;
      continue;
    }
    if (opts.mode === 'retry_unresolved') {
      if (isResolved) {
        existing.upstreamHash = hash;
        skippedLockedOrVerified++;
        continue;
      }
    } else {
      // Preserve verified/auto entries when only country suffix changed ('Taiwan Region' -> 'Taiwan')
      const legacyTwHash =
        regionFromCountry(rest.country) === 'TW'
          ? computeUpstreamHash({
              ...rest,
              addressEn: rest.addressEn.replace(/,\s*Taiwan\b/i, ', Taiwan Region'),
            })
          : '';
      if (isResolved && (existing.upstreamHash === hash || (legacyTwHash && existing.upstreamHash === legacyTwHash))) {
        existing.upstreamHash = hash;
        skippedLockedOrVerified++;
        continue;
      }
    }

    unresolvedById.set(rest.id, rest);
  }
  console.log(
    `Incremental diff: skipped=${skippedLockedOrVerified}, queued_for_open_funnel=${unresolvedById.size}`
  );

  const stats = {
    accept(rest, zhName, source, status, confidence, evidence, isEnglishOfficial = false) {
      const region = regionFromCountry(rest.country);
      const variants = isEnglishOfficial
        ? { zhNameOfficial: rest.nameEn, zhNameTw: rest.nameEn, zhNameCn: rest.nameEn }
        : computeVariants(zhName, region);
      registry.entries[rest.id] = {
        upstreamHash: computeUpstreamHash(rest),
        region,
        nameEn: rest.nameEn,
        zhNameOfficial: variants.zhNameOfficial,
        zhNameTw: variants.zhNameTw,
        zhNameCn: variants.zhNameCn,
        isEnglishOfficial: Boolean(isEnglishOfficial),
        status,
        source,
        confidence,
        evidence,
        updatedAt: nowIso,
      };
      acceptedBySource[source] = (acceptedBySource[source] || 0) + 1;
    },
    recordCandidate(id, zhName, source, score, evidence) {
      const prev = bestCandidateById.get(id);
      if (!prev || score > prev.score) {
        bestCandidateById.set(id, { zhName, source, score, evidence });
      }
    },
  };

  if (unresolvedById.size > 0) {
    await runLayer1aEnWikipedia(unresolvedById, stats);
    const wikiPool = (await runLayer1Wikipedia(unresolvedById, stats)) || [];
    await runLayer1bWikidata(unresolvedById, stats);
    await runLayer2aHkFehd(unresolvedById, stats);
    await runLayer2bTwTourism(unresolvedById, stats, sharedPhoneKeys);
    await runLayer2cTwTainanOpen(unresolvedById, stats, sharedPhoneKeys);
    if (!opts.skipOverpass) {
      await runLayer3OsmOverpass(unresolvedById, stats, opts.maxOverpassBatches, sharedPhoneKeys);
    } else {
      console.log('\n[Layer 3] Skipped (--skip-overpass)');
    }
    await runLayer4OfficialWebsites(unresolvedById, stats, wikiPool);
    runLayer5BrandPropagation(allTargets, registry.entries, unresolvedById, stats);
  }

  // Record mid-confidence needs_review candidates (never overwrite locked_manual / verified)
  for (const [id, cand] of bestCandidateById.entries()) {
    if (!unresolvedById.has(id)) continue;
    const existing = registry.entries[id];
    if (existing && ['locked_manual', 'verified_official', 'auto_high_conf'].includes(existing.status)) {
      continue;
    }
    const rest = unresolvedById.get(id);
    const region = regionFromCountry(rest.country);
    const variants = computeVariants(cand.zhName, region);
    registry.entries[id] = {
      upstreamHash: computeUpstreamHash(rest),
      region,
      nameEn: rest.nameEn,
      zhNameOfficial: variants.zhNameOfficial,
      zhNameTw: variants.zhNameTw,
      zhNameCn: variants.zhNameCn,
      isEnglishOfficial: false,
      status: 'needs_review',
      source: cand.source,
      confidence: cand.score,
      evidence: cand.evidence,
      updatedAt: nowIso,
    };
  }

  // Write deterministically sorted registry
  const sortedEntries = {};
  for (const key of Object.keys(registry.entries).sort()) {
    sortedEntries[key] = registry.entries[key];
  }
  registry.version = 1;
  registry.updatedAt = nowIso;
  registry.entries = sortedEntries;
  await fs.writeFile(REGISTRY_PATH, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');

  // Write UTF-8 BOM review queue CSV for all unresolved / needs_review target restaurants
  const csvHeader = [
    'restaurantId',
    'region',
    'city',
    'award',
    'nameEn',
    'status',
    'candidateZh',
    'candidateSource',
    'candidateScore',
    'phone',
    'websiteUrl',
    'michelinUrlLocal',
  ];
  const csvLines = [csvHeader.map(csvEscape).join(',')];
  for (const rest of allTargets) {
    const entry = sortedEntries[rest.id];
    const resolved =
      entry && ['locked_manual', 'verified_official', 'auto_high_conf'].includes(entry.status);
    if (resolved) continue;
    const region = regionFromCountry(rest.country);
    csvLines.push(
      [
        rest.id,
        region,
        rest.location.split(',')[0].trim(),
        rest.award,
        rest.nameEn,
        entry?.status || 'unresolved',
        entry?.zhNameOfficial || '',
        entry?.source || '',
        entry?.confidence ?? '',
        rest.phone || '',
        rest.websiteUrl || '',
        rest.michelinUrlLocal || '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  await fs.writeFile(REVIEW_CSV_PATH, `\uFEFF${csvLines.join('\r\n')}\r\n`, 'utf8');

  // Print summary
  console.log('\n=== Chinese Name Registry Sync Summary ===');
  console.log('Newly accepted by source:', acceptedBySource);
  for (const t of TARGET_FILES) {
    if (opts.region !== 'ALL' && opts.region !== t.region) continue;
    const regList = allTargets.filter((r) => regionFromCountry(r.country) === t.region);
    const resolved = regList.filter((r) => {
      const e = sortedEntries[r.id];
      return e && ['locked_manual', 'verified_official', 'auto_high_conf'].includes(e.status);
    }).length;
    const review = regList.filter((r) => sortedEntries[r.id]?.status === 'needs_review').length;
    console.log(
      `  • ${t.region}: ${resolved}/${regList.length} (${((resolved * 100) / Math.max(1, regList.length)).toFixed(1)}%) resolved | needs_review=${review} | unresolved=${regList.length - resolved - review}`
    );
  }
  console.log(`Wrote ${REGISTRY_PATH} (${Object.keys(sortedEntries).length} entries)`);
  console.log(`Wrote ${REVIEW_CSV_PATH} (${csvLines.length - 1} rows)`);
}

main().catch((err) => {
  console.error('sync-zh-names failed:', err);
  process.exit(1);
});
