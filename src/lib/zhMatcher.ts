import type { RestaurantRecord, ZhRegistryEntry } from '../types/michelin';

export type PinyinFn = (
  text: string,
  options?: { toneType?: 'none' | 'symbol' | 'num'; type?: 'array' | 'string'; nonZh?: 'removed' | 'consecutive' | 'spaced' }
) => string[] | string;

export function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

export function splitBrandAndBranch(name: string): { base: string; branch: string } {
  const s = String(name || '').trim();
  const m = s.match(/^(.*?)\s*[（(]([^（）()]+)[）)]\s*$/);
  if (m && m[1].trim().length >= 2) {
    return { base: m[1].trim(), branch: m[2].trim() };
  }
  return { base: s, branch: '' };
}

export function normalizeLatinText(text: string): string {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[&＆]/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EXACT_ROMAN_MAP: Record<string, string> = {
  kee: 'ji',
  heung: 'xiang',
  lung: 'long',
  loong: 'long',
  wong: 'wang',
  chan: 'chen',
  cheung: 'zhang',
  leung: 'liang',
  kwok: 'guo',
  tsang: 'zeng',
  lam: 'lin',
  lau: 'liu',
  mak: 'mai',
  yeung: 'yang',
  wing: 'yong',
  hing: 'xing',
  wah: 'hua',
  fuk: 'fu',
  fook: 'fu',
  lok: 'le',
  kam: 'jin',
  chuen: 'quan',
  tong: 'tang',
  tai: 'da',
  yat: 'yi',
  sum: 'xin',
  hon: 'han',
  ho: 'he',
  hung: 'hong',
  ting: 'ding',
  ping: 'bing',
  tsui: 'cui',
  chiu: 'zhao',
  chow: 'zhou',
  kwan: 'guan',
  poon: 'pan',
  tam: 'tan',
  yuen: 'yuan',
  yau: 'qiu',
  fung: 'feng',
  tsoi: 'cai',
  tsai: 'cai',
  choy: 'cai',
  choi: 'cai',
  lee: 'li',
  lei: 'li',
  ng: 'wu',
  sze: 'shi',
  hsieh: 'xie',
  hsu: 'xu',
  chang: 'zhang',
  chao: 'zhao',
  cheng: 'zheng',
  chien: 'qian',
  chou: 'zhou',
  chu: 'zhu',
  chung: 'zhong',
  hsin: 'xin',
  hsing: 'xing',
  huang: 'huang',
  kao: 'gao',
  kuo: 'guo',
  kung: 'gong',
  mien: 'mian',
  niu: 'niu',
  pai: 'bai',
  pao: 'bao',
  pei: 'bei',
  shih: 'shi',
  ssu: 'si',
  sung: 'song',
  ta: 'da',
  tao: 'dao',
  tien: 'tian',
  tsao: 'cao',
  tseng: 'zeng',
  tso: 'zuo',
  tsu: 'zu',
  tsung: 'zong',
  tu: 'du',
  tuan: 'duan',
  tung: 'dong',
  tzu: 'zi',
  tz: 'zi',
  yeh: 'ye',
  yen: 'yan',
};

export function canonicalizeRomanizationToken(raw: string): string {
  let t = normalizeLatinText(raw).replace(/\s+/g, '');
  if (!t) return '';
  if (EXACT_ROMAN_MAP[t]) return EXACT_ROMAN_MAP[t];

  t = t
    .replace(/^tzu/, 'zi')
    .replace(/^tz/, 'z')
    .replace(/^ts/, 'c')
    .replace(/^hs/, 'x')
    .replace(/^chih/, 'zhi')
    .replace(/^shih/, 'shi')
    .replace(/^ssu/, 'si')
    .replace(/^kuo/, 'guo')
    .replace(/^kuei/, 'gui')
    .replace(/^kung/, 'gong')
    .replace(/^tung/, 'dong')
    .replace(/^tien/, 'tian')
    .replace(/^tao/, 'dao')
    .replace(/^pao/, 'bao')
    .replace(/^pei/, 'bei')
    .replace(/^mien/, 'mian')
    .replace(/^ch/, 'zh')
    .replace(/^oo/, 'u')
    .replace(/^ee/, 'i')
    .replace(/eung$/, 'iang')
    .replace(/ung$/, 'ong')
    .replace(/uk$/, 'u')
    .replace(/ok$/, 'e');

  return t;
}

const SEMANTIC_WORD_MAP: { en: string[]; zh: string[] }[] = [
  { en: ['beef'], zh: ['牛', '牛肉'] },
  { en: ['pork', 'pig'], zh: ['豬', '猪', '豚', '肉'] },
  { en: ['chicken'], zh: ['雞', '鸡', '鳥', '鸟'] },
  { en: ['duck'], zh: ['鴨', '鸭'] },
  { en: ['goose'], zh: ['鵝', '鹅'] },
  { en: ['fish'], zh: ['魚', '鱼'] },
  { en: ['milkfish'], zh: ['虱目魚', '蝨目魚', '虱目', '蝨目'] },
  { en: ['crab'], zh: ['蟹'] },
  { en: ['prawn', 'shrimp'], zh: ['蝦', '虾'] },
  { en: ['oyster'], zh: ['蚵', '蠔', '蚝', '牡蠣', '牡蛎'] },
  { en: ['lamb', 'goat'], zh: ['羊', '羊肉'] },
  { en: ['noodle', 'noodles', 'ramen', 'udon', 'soba', 'vermicelli'], zh: ['麵', '面', '拉麵', '拉面', '粉', '米粉', '冬粉', '麵線', '面线', '米線', '米线', '烏龍', '乌龙', '蕎麥', '荞麦'] },
  { en: ['rice', 'sticky', 'glutinous', 'migao'], zh: ['飯', '饭', '米', '油飯', '油饭', '米糕', '米粿', '碗粿', '煲仔', '肉燥', '滷肉', '魯肉'] },
  { en: ['congee', 'porridge'], zh: ['粥', '鹹粥', '咸粥'] },
  { en: ['dumpling', 'dumplings', 'bao', 'bun', 'buns'], zh: ['餃', '饺', '包', '點心', '点心', '小籠', '小笼'] },
  { en: ['wonton', 'wanton'], zh: ['雲吞', '云吞', '餛飩', '馄饨', '抄手', '扁食', '扁肉'] },
  { en: ['guabao'], zh: ['刈包', '割包'] },
  { en: ['bawan', 'meatball', 'meatballs'], zh: ['肉圓', '肉圆', '貢丸', '贡丸', '魚丸', '鱼丸'] },
  { en: ['knuckle', 'trotter'], zh: ['豬腳', '猪脚', '腿庫', '蹄膀'] },
  { en: ['taro'], zh: ['芋', '芋圓', '芋圆'] },
  { en: ['tofu', 'beancurd'], zh: ['豆腐', '豆花', '豆漿', '豆浆', '荳品'] },
  { en: ['turnip', 'radish'], zh: ['蘿蔔', '萝卜', '菜頭', '菜头', '粿'] },
  { en: ['angelica', 'herb', 'herbal'], zh: ['當歸', '当归', '藥膳', '药膳', '中藥'] },
  { en: ['smoked'], zh: ['燻', '熏', '煙燻'] },
  { en: ['curry'], zh: ['咖哩', '咖喱'] },
  { en: ['oden'], zh: ['黑輪', '關東煮', '关东煮'] },
  { en: ['shabu'], zh: ['涮', '火鍋', '火锅'] },
  { en: ['tea'], zh: ['茶'] },
  { en: ['soup'], zh: ['湯', '汤', '羹'] },
  { en: ['vegetarian', 'veggie', 'vegan'], zh: ['素', '齋', '斋', '蔬'] },
  { en: ['seafood'], zh: ['海鮮', '海鲜', '漁', '渔', '海'] },
  { en: ['steak', 'steakhouse', 'grill'], zh: ['牛排', '扒', '燒', '烧', '烤'] },
  { en: ['sushi'], zh: ['壽司', '寿司', '鮨'] },
  { en: ['hotpot', 'hot pot', 'pot'], zh: ['鍋', '锅', '煲'] },
  { en: ['roast', 'bbq', 'barbecue'], zh: ['燒', '烧', '烤', '臘', '腊'] },
  { en: ['kitchen', 'bistro', 'canteen', 'eatery', 'diner'], zh: ['廚', '厨', '小館', '小馆', '食堂', '飯廳', '饭厅', '坊', '記', '记', '莊', '庄'] },
  { en: ['house', 'hall', 'palace', 'pavilion', 'court', 'garden', 'mansion'], zh: ['樓', '楼', '閣', '阁', '軒', '轩', '堂', '宮', '宫', '館', '馆', '居', '園', '园', '苑', '府', '屋', '院', '舍', '庭'] },
  { en: ['restaurant'], zh: ['餐廳', '餐厅', '餐館', '餐馆', '飯店', '饭店', '酒樓', '酒楼', '酒家', '菜館', '菜馆', '小館', '小馆', '食府', '食肆', '店'] },
  { en: ['shop', 'store', 'stall'], zh: ['店', '鋪', '铺', '攤', '摊', '號', '号', '記', '记'] },
  { en: ['bakery', 'pastry', 'cake'], zh: ['餅', '饼', '包', '糕', '粿', '點', '点'] },
  { en: ['dim sum', 'dimsum'], zh: ['點心', '点心', '茶樓', '茶楼'] },
  { en: ['rice cake'], zh: ['米糕', '米粿', '碗粿', '年糕', '糕', '粿'] },
  { en: ['no name', 'unnamed'], zh: ['無名', '无名'] },
  { en: ['braised pork', 'lu rou', 'rou zao'], zh: ['滷肉', '魯肉', '肉燥'] },
  { en: ['mee sua'], zh: ['麵線', '面线'] },
  { en: ['may'], zh: ['五月'] },
  { en: ['snow'], zh: ['雪'] },
  { en: ['page'], zh: ['頁', '页'] },
  { en: ['braised'], zh: ['滷', '卤', '魯', '鲁', '紅燒', '红烧', '燉', '炖'] },
  { en: ['fried', 'crispy'], zh: ['炸', '煎', '炒', '酥', '脆'] },
  { en: ['steamed'], zh: ['蒸', '清蒸'] },
  { en: ['spicy', 'chili', 'sichuan'], zh: ['辣', '麻', '川'] },
  { en: ['cantonese'], zh: ['粵', '粤', '廣', '广', '港'] },
  { en: ['taiwanese'], zh: ['臺', '台'] },
  { en: ['hakka', 'hakkanese'], zh: ['客家', '客'] },
  { en: ['hunan'], zh: ['湘'] },
  { en: ['shanghai'], zh: ['滬', '沪', '上海'] },
];

const SEMANTIC_STOP_EN = new Set([
  'the', 'a', 'an', 'of', 'and', 'at', 'by', 'in', 'on', 'for', 'to', 'de', 'la', 'le',
  'restaurant', 'kitchen', 'house', 'shop', 'store', 'food', 'dining', 'room', 'bistro',
  'cafe', 'bar', 'no', 'new', 'old',
]);

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  const dp = new Uint16Array(lb + 1);
  for (let j = 0; j <= lb; j++) dp[j] = j;
  for (let i = 1; i <= la; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[lb];
}

export function stringSimilarity(a: string, b: string): number {
  const na = normalizeLatinText(a);
  const nb = normalizeLatinText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const ca = na.replace(/\s+/g, '');
  const cb = nb.replace(/\s+/g, '');
  const charSim = 1 - levenshtein(ca, cb) / Math.max(1, Math.max(ca.length, cb.length));
  const ta = new Set(na.split(' ').filter(Boolean));
  const tb = new Set(nb.split(' ').filter(Boolean));
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  const jaccard = inter / Math.max(1, ta.size + tb.size - inter);
  const subBonus = maxLen >= 4 && (na.includes(nb) || nb.includes(na)) ? Math.min(na.length, nb.length) / maxLen : 0;
  return Math.max(charSim, jaccard * 0.95, subBonus * 0.9);
}

export interface PhoneticScoreResult {
  score: number;
  isVerbatimLatin: boolean;
  exactPinyin: boolean;
}

export function computePhoneticScore(
  zhName: string,
  enName: string,
  pinyinFn: PinyinFn
): PhoneticScoreResult {
  const rawZh = String(zhName || '').trim();
  const rawEn = String(enName || '').trim();
  if (!rawZh || !rawEn) return { score: 0, isVerbatimLatin: false, exactPinyin: false };

  const zhBase = splitBrandAndBranch(rawZh).base;
  const enBase = splitBrandAndBranch(rawEn).base;
  const normZh = normalizeLatinText(zhBase);
  const normEn = normalizeLatinText(enBase);

  if (!hasCjk(zhBase)) {
    const sim = normZh && normEn ? stringSimilarity(normZh, normEn) : 0;
    return { score: sim, isVerbatimLatin: sim >= 0.85, exactPinyin: false };
  }

  const latinPartsInZh = zhBase.match(/[A-Za-z][A-Za-z0-9&'\-.\s]{1,}/g) || [];
  let inlineLatinSim = 0;
  for (const lp of latinPartsInZh) {
    const s = stringSimilarity(lp, enBase);
    if (s > inlineLatinSim) inlineLatinSim = s;
  }
  if (inlineLatinSim >= 0.88) {
    return { score: Math.min(1, 0.92 + inlineLatinSim * 0.08), isVerbatimLatin: false, exactPinyin: false };
  }

  const zhOnlyCjk = zhBase.replace(/[^\u4e00-\u9fff]/g, '');
  const rawArr = zhOnlyCjk
    ? pinyinFn(zhOnlyCjk, { toneType: 'none', type: 'array', nonZh: 'removed' })
    : [];
  const zhSyllables = (Array.isArray(rawArr) ? rawArr : String(rawArr).split(/\s+/))
    .map((s) => String(s || '').toLowerCase().replace(/ü/g, 'u').replace(/[^a-z]/g, ''))
    .filter(Boolean);
  const zhCompact = zhSyllables.join('');

  const enTokensRaw = normEn.split(' ').filter(Boolean);
  const enCanonicalTokens = enTokensRaw.map(canonicalizeRomanizationToken).filter(Boolean);
  const enCompactRaw = enTokensRaw.join('');
  const enCompactCan = enCanonicalTokens.join('');

  if (zhCompact && enCompactRaw && zhCompact === enCompactRaw) {
    return { score: 1.0, isVerbatimLatin: false, exactPinyin: true };
  }
  if (zhCompact && enCompactCan && zhCompact === enCompactCan) {
    return { score: 0.98, isVerbatimLatin: false, exactPinyin: true };
  }

  const enNoStop = enTokensRaw.filter((t) => !SEMANTIC_STOP_EN.has(t));
  const enNoStopCan = enNoStop.map(canonicalizeRomanizationToken);
  const compactCandidates = [
    enCompactRaw,
    enCompactCan,
    enNoStop.join(''),
    enNoStopCan.join(''),
  ].filter(Boolean);

  let bestCompactSim = 0;
  for (const cand of compactCandidates) {
    if (!zhCompact) break;
    const dist = levenshtein(zhCompact, cand);
    const sim = 1 - dist / Math.max(zhCompact.length, cand.length, 1);
    if (sim > bestCompactSim) bestCompactSim = sim;
    if (cand.startsWith(zhCompact) && zhCompact.length >= 4) {
      const pSim = Math.max(0.75, zhCompact.length / cand.length + 0.15);
      if (pSim > bestCompactSim) bestCompactSim = Math.min(0.95, pSim);
    }
    if (zhCompact.startsWith(cand) && cand.length >= 4) {
      const pSim = Math.max(0.72, cand.length / zhCompact.length + 0.15);
      if (pSim > bestCompactSim) bestCompactSim = Math.min(0.92, pSim);
    }
  }

  let tokenMatches = 0;
  const matchedZhIdx = new Set<number>();
  for (let i = 0; i < enTokensRaw.length; i++) {
    const etRaw = enTokensRaw[i];
    const etCan = enCanonicalTokens[i];
    if (etRaw.length < 2 && etRaw !== 'a') continue;

    let matched = false;
    for (let j = 0; j < zhSyllables.length; j++) {
      if (matchedZhIdx.has(j)) continue;
      const zs = zhSyllables[j];
      const zCan = canonicalizeRomanizationToken(zs);
      if (zs === etRaw || zCan === etCan || (zs.length >= 3 && levenshtein(zs, etCan) <= 1)) {
        matchedZhIdx.add(j);
        tokenMatches += 1;
        matched = true;
        break;
      }
    }
    if (!matched && etCan.length >= 4) {
      for (let j = 0; j < zhSyllables.length - 1; j++) {
        const pair = zhSyllables[j] + zhSyllables[j + 1];
        const pairCan =
          canonicalizeRomanizationToken(zhSyllables[j]) +
          canonicalizeRomanizationToken(zhSyllables[j + 1]);
        if (pair === etRaw || pairCan === etCan || (pair.length >= 5 && levenshtein(pair, etCan) <= 1)) {
          tokenMatches += 1.4;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      for (const entry of SEMANTIC_WORD_MAP) {
        if (entry.en.includes(etRaw) && entry.zh.some((kw) => zhBase.includes(kw))) {
          tokenMatches += 0.75;
          matched = true;
          break;
        }
      }
    }
  }

  for (const entry of SEMANTIC_WORD_MAP) {
    if (entry.en.some((p) => p.includes(' ') && normEn.includes(p)) && entry.zh.some((kw) => zhBase.includes(kw))) {
      tokenMatches += 0.9;
    }
  }

  const totalUnits = Math.max(
    1,
    Math.min(Math.max(enTokensRaw.length, zhSyllables.length), enTokensRaw.length + 1)
  );
  const enCoverage = tokenMatches / Math.max(1, enTokensRaw.length);
  const zhCoverage = matchedZhIdx.size / Math.max(1, zhSyllables.length);
  const hybridSim = Math.min(1, enCoverage * 0.7 + zhCoverage * 0.3);

  const finalScore = Math.max(bestCompactSim, hybridSim, inlineLatinSim * 0.9, (tokenMatches / totalUnits) * 0.9);
  return {
    score: Number(Math.min(1, finalScore).toFixed(4)),
    isVerbatimLatin: false,
    exactPinyin: bestCompactSim >= 0.96,
  };
}

export function solveBipartiteMatching(
  weights: number[][]
): { row: number; col: number; weight: number }[] {
  const nRows = weights.length;
  if (nRows === 0) return [];
  const nCols = weights[0]?.length || 0;
  if (nCols === 0) return [];

  const size = Math.max(nRows, nCols);
  let maxW = 0;
  for (let i = 0; i < nRows; i++) {
    for (let j = 0; j < nCols; j++) {
      if (weights[i][j] > maxW) maxW = weights[i][j];
    }
  }
  if (maxW <= 0) return [];

  const cost = Array.from({ length: size + 1 }, () => new Float64Array(size + 1));
  for (let i = 1; i <= size; i++) {
    for (let j = 1; j <= size; j++) {
      const w = i <= nRows && j <= nCols ? Math.max(0, weights[i - 1][j - 1]) : 0;
      cost[i][j] = maxW - w;
    }
  }

  const u = new Float64Array(size + 1);
  const v = new Float64Array(size + 1);
  const p = new Int32Array(size + 1);
  const way = new Int32Array(size + 1);

  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(size + 1).fill(Infinity);
    const used = new Uint8Array(size + 1);

    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (!used[j]) {
          const cur = cost[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const matches: { row: number; col: number; weight: number }[] = [];
  for (let j = 1; j <= size; j++) {
    const i = p[j];
    if (i >= 1 && i <= nRows && j >= 1 && j <= nCols) {
      const w = weights[i - 1][j - 1];
      if (w > 0) matches.push({ row: i - 1, col: j - 1, weight: w });
    }
  }
  return matches.sort((a, b) => b.weight - a.weight);
}

const MICHELIN_BOILERPLATE_RE =
  /^(可供訂位|線上訂位|預訂|立即預訂|book a table|reserve now|reserve|save|收藏|筆記|曾經到訪|保存|收藏夾|顯示更多|顯示更少|篩選|排序|地圖|列表|上一頁|下一頁|next|previous|cookie|探索米其林指南推薦名單|米其林指南|發現資訊過時.*)$/i;
const MICHELIN_PRICE_CUISINE_RE = /^\${1,4}\s*[·•・]\s*.+$/;
const MICHELIN_CITY_REGION_RE =
  /^[A-Za-z][A-Za-z\s.'\-]{1,40},\s*(臺灣|台灣|Taiwan|香港|Hong Kong|中國大陸|China|中國|中国)$/i;
const MICHELIN_PAGINATION_RE = /\d[\d,]*\s*[-–—]\s*\d[\d,]*\s*共\s*[\d,]+\s*個餐廳/;

export function parseOfficialChineseListText(rawText: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const lines = String(rawText || '')
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parts: string[] = [];
  for (const line of lines) {
    if (MICHELIN_BOILERPLATE_RE.test(line)) continue;
    if (MICHELIN_PRICE_CUISINE_RE.test(line)) continue;
    if (MICHELIN_CITY_REGION_RE.test(line)) continue;
    if (MICHELIN_PAGINATION_RE.test(line)) continue;
    if (/^\d{1,3}$/.test(line)) continue;
    for (const seg of line.split(/[,，、;；]+/)) {
      const t = seg.trim();
      if (t) parts.push(t);
    }
  }

  for (let item of parts) {
    if (MICHELIN_BOILERPLATE_RE.test(item)) continue;
    if (MICHELIN_PRICE_CUISINE_RE.test(item)) continue;
    if (MICHELIN_CITY_REGION_RE.test(item)) continue;
    if (MICHELIN_PAGINATION_RE.test(item)) continue;
    if (/^\d{1,3}$/.test(item)) continue;

    item = item
      .replace(/^[\s*\-•·‧▪▸>]+/, '')
      .replace(/^\d{1,3}[\.\)、]\s*/, '')
      .replace(/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]+\s*/, '')
      .replace(/^\[\d{1,3}\]\s*/, '')
      .replace(/[★⭐☆🌱🍃]/g, '')
      .replace(
        /\s*(三星|二星|一星|米其林三星|米其林二星|米其林一星|米其林綠星|米芝蓮三星|米芝蓮二星|米芝蓮一星|必比登推介|必比登|新入選|入選餐廳|新上榜|蟬聯|晉升|升級)\s*$/g,
        ''
      )
      .replace(
        /\s*[-–—|｜]\s*(粵菜|臺灣菜|台灣菜|川菜|小吃|麵食|法國菜|時尚.*|創新.*|日本菜|壽司|素食|海鮮)\s*$/,
        ''
      )
      .trim();

    if (!item || item.length < 1 || item.length > 60) continue;
    if (MICHELIN_BOILERPLATE_RE.test(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export interface BipartiteMatchItem {
  restaurant: RestaurantRecord;
  zhName: string;
  score: number;
  isEnglishOfficial: boolean;
  source: 'bipartite_list_match' | 'bipartite_llm_closed_set' | 'manual';
}

export function runZeroTokenBipartiteMatch(
  restaurants: RestaurantRecord[],
  zhNames: string[],
  pinyinFn: PinyinFn,
  minScore = 0.62
): {
  matched: BipartiteMatchItem[];
  unmatchedRestaurants: RestaurantRecord[];
  unmatchedZhNames: string[];
} {
  if (restaurants.length === 0 || zhNames.length === 0) {
    return {
      matched: [],
      unmatchedRestaurants: [...restaurants],
      unmatchedZhNames: [...zhNames],
    };
  }

  const weights: number[][] = restaurants.map((r) =>
    zhNames.map((zh) => {
      const res = computePhoneticScore(zh, r.nameEn, pinyinFn);
      return res.score >= minScore ? Math.round(res.score * 1000) : 0;
    })
  );

  const pairs = solveBipartiteMatching(weights);
  const usedRows = new Set<number>();
  const usedCols = new Set<number>();
  const matched: BipartiteMatchItem[] = [];

  for (const pair of pairs) {
    usedRows.add(pair.row);
    usedCols.add(pair.col);
    const r = restaurants[pair.row];
    const zh = zhNames[pair.col];
    const phonetic = computePhoneticScore(zh, r.nameEn, pinyinFn);
    matched.push({
      restaurant: r,
      zhName: zh,
      score: Math.round(phonetic.score * 100),
      isEnglishOfficial: phonetic.isVerbatimLatin,
      source: 'bipartite_list_match',
    });
  }

  const unmatchedRestaurants = restaurants.filter((_, idx) => !usedRows.has(idx));
  const unmatchedZhNames = zhNames.filter((_, idx) => !usedCols.has(idx));
  return { matched, unmatchedRestaurants, unmatchedZhNames };
}

export function buildRegistryPatchFromMatches(
  region: 'TW' | 'HK' | 'CN',
  matches: BipartiteMatchItem[]
): { version: number; updatedAt: string; entries: Record<string, Partial<ZhRegistryEntry>> } {
  const now = new Date().toISOString();
  const entries: Record<string, Partial<ZhRegistryEntry>> = {};
  for (const m of matches) {
    entries[m.restaurant.id] = {
      region,
      nameEn: m.restaurant.nameEn,
      zhNameOfficial: m.zhName,
      zhNameTw: m.zhName,
      zhNameCn: m.zhName,
      isEnglishOfficial: m.isEnglishOfficial,
      status: 'verified_official',
      source: m.source,
      confidence: m.score,
      evidence: `closed_set_match; score=${m.score}`,
      updatedAt: now,
    };
  }
  return { version: 1, updatedAt: now, entries };
}

export interface ParsedMichelinHtmlCard {
  slug: string;
  title: string;
  href: string;
  fromHeading: boolean;
}

export interface SlugCalibrationItem {
  restaurant: RestaurantRecord;
  slug: string;
  officialName: string;
  existingName: string;
  isEnglishOfficial: boolean;
  existingSource: 'override' | 'registry' | 'none';
}

export interface SlugCalibrationDiffResult {
  newResolved: SlugCalibrationItem[];
  diffs: SlugCalibrationItem[];
  unchangedCount: number;
  ignoredSlugs: string[];
}

const SKIP_ANCHOR_TEXT_RE =
  /^(可供訂位|線上訂位|預訂|立即預訂|book a table|book now|book|reserve now|reserve|view|details|查看|了解更多|更多資訊|read more|save|收藏)$/i;

/**
 * Extracts the deterministic restaurant URL slug from a Michelin Guide link.
 * Ignores hotel pages, listing pages, and query/hash fragments.
 */
export function extractMichelinRestaurantSlug(rawUrl: string): string | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  if (/\/hotel(s)?\//i.test(s)) return null;
  const m = s.match(/\/restaurant\/([^/?#"'\s<>]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).trim().toLowerCase() || null;
  } catch {
    return m[1].trim().toLowerCase() || null;
  }
}

function cleanExtractedCardTitle(raw: string): string {
  const text = String(raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || text.length > 100) return '';
  if (SKIP_ANCHOR_TEXT_RE.test(text)) return '';
  if (MICHELIN_BOILERPLATE_RE.test(text)) return '';
  if (MICHELIN_PRICE_CUISINE_RE.test(text)) return '';
  return text;
}

function decodeBasicHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number.parseInt(code, 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : _;
    });
}

/**
 * Safely parses user-pasted clipboard `text/html` or user-saved `.html` listing pages
 * entirely client-side (no network requests, no script execution).
 * Prioritizes heading links (`h1-h4 a`) over cover/action links and deduplicates by slug.
 */
export function parseMichelinListingHtml(html: string): ParsedMichelinHtmlCard[] {
  const source = String(html || '');
  if (!source.trim()) return [];

  const bySlug = new Map<string, ParsedMichelinHtmlCard>();
  const register = (href: string, rawText: string, fromHeading: boolean) => {
    const slug = extractMichelinRestaurantSlug(href);
    if (!slug) return;
    const title = cleanExtractedCardTitle(rawText);
    if (!title) return;
    const prev = bySlug.get(slug);
    if (!prev || (fromHeading && !prev.fromHeading)) {
      bySlug.set(slug, { slug, title, href, fromHeading });
    }
  };

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(source, 'text/html');
    // Pass 1: Heading links (card titles on Michelin Guide listings)
    const headingLinks = doc.querySelectorAll(
      'h1 a[href*="/restaurant/"], h2 a[href*="/restaurant/"], h3 a[href*="/restaurant/"], h4 a[href*="/restaurant/"]'
    );
    for (const a of headingLinks) {
      const href = a.getAttribute('href') || '';
      register(href, a.textContent || '', true);
    }
    // Pass 2: Any remaining anchor containing restaurant slug and non-boilerplate text
    const allLinks = doc.querySelectorAll('a[href*="/restaurant/"]');
    for (const a of allLinks) {
      const href = a.getAttribute('href') || '';
      const slug = extractMichelinRestaurantSlug(href);
      if (!slug || bySlug.has(slug)) continue;
      // Prefer inner heading if the card wraps the entire block in an <a>
      const innerHeading = a.querySelector('h1, h2, h3, h4, .card__menu-content--title');
      const rawText = innerHeading?.textContent || a.textContent || '';
      register(href, rawText, Boolean(innerHeading));
    }
    return [...bySlug.values()];
  }

  // Non-DOM fallback (e.g. Node unit tests without jsdom)
  const headingRe = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  const anchorRe = /<a\b[^>]*href=["']([^"']*\/restaurant\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(source)) !== null) {
    const inner = hm[1];
    anchorRe.lastIndex = 0;
    const am = anchorRe.exec(inner);
    if (am) {
      const text = decodeBasicHtmlEntities(am[2].replace(/<[^>]+>/g, ' '));
      register(am[1], text, true);
    }
  }
  anchorRe.lastIndex = 0;
  let am: RegExpExecArray | null;
  while ((am = anchorRe.exec(source)) !== null) {
    const text = decodeBasicHtmlEntities(am[2].replace(/<[^>]+>/g, ' '));
    register(am[1], text, false);
  }
  return [...bySlug.values()];
}

/**
 * Performs closed-set exact slug joining between loaded region restaurants and
 * user-accumulated Michelin listing entries, splitting results into new fills vs diffs.
 */
export function buildSlugCalibrationDiff(
  restaurants: RestaurantRecord[],
  extractedBySlug: Record<string, string>,
  overrides: Record<string, { customLocalName?: string } | undefined>
): SlugCalibrationDiffResult {
  const restBySlug = new Map<string, RestaurantRecord>();
  for (const r of restaurants) {
    const slug =
      extractMichelinRestaurantSlug(r.michelinUrlLocal) ||
      extractMichelinRestaurantSlug(r.michelinUrlEn);
    if (slug && !restBySlug.has(slug)) {
      restBySlug.set(slug, r);
    }
  }

  const newResolved: SlugCalibrationItem[] = [];
  const diffs: SlugCalibrationItem[] = [];
  const ignoredSlugs: string[] = [];
  let unchangedCount = 0;

  for (const [slug, rawOfficial] of Object.entries(extractedBySlug)) {
    const officialName = String(rawOfficial || '').trim();
    if (!officialName) continue;
    const r = restBySlug.get(slug.toLowerCase());
    if (!r) {
      ignoredSlugs.push(slug);
      continue;
    }

    const overrideName = overrides[r.id]?.customLocalName?.trim() || '';
    const registryName = r.nameZh?.trim() || '';
    const existingName = overrideName || registryName;
    const existingSource: 'override' | 'registry' | 'none' = overrideName
      ? 'override'
      : registryName
        ? 'registry'
        : 'none';
    const isEnglishOfficial = !hasCjk(officialName);

    const item: SlugCalibrationItem = {
      restaurant: r,
      slug,
      officialName,
      existingName,
      isEnglishOfficial,
      existingSource,
    };

    if (!existingName) {
      newResolved.push(item);
    } else if (existingName !== officialName) {
      diffs.push(item);
    } else {
      unchangedCount++;
    }
  }

  return { newResolved, diffs, unchangedCount, ignoredSlugs };
}

