import crypto from 'node:crypto';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat, lng) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x, y) {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function wgs84ToGcj02(lat, lng) {
  if (outOfChina(lat, lng)) return { lat, lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

/**
 * Inverse GCJ-02 -> WGS-84 conversion with 2-step iterative refinement (< 0.5m accuracy).
 */
export function gcj02ToWgs84(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || outOfChina(lat, lng)) {
    return { lat, lng };
  }
  let wLat = lat;
  let wLng = lng;
  for (let i = 0; i < 3; i++) {
    const g = wgs84ToGcj02(wLat, wLng);
    wLat -= g.lat - lat;
    wLng -= g.lng - lng;
  }
  return { lat: Number(wLat.toFixed(6)), lng: Number(wLng.toFixed(6)) };
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function regionFromCountry(country) {
  if (country === 'Taiwan' || country === 'Taiwan Region') return 'TW';
  if (country === 'Hong Kong SAR') return 'HK';
  if (country === 'Chinese Mainland') return 'CN';
  return null;
}

export function computeUpstreamHash(record) {
  const payload = [
    record.nameEn || '',
    record.addressEn || '',
    record.phone || '',
    record.award || '',
  ].join('|');
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

/**
 * Normalize phone numbers across TW (+886), HK (+852), and CN (+86).
 * Returns canonical digit keys (minimum 7 digits).
 */
export function normalizePhoneKeys(rawPhone, region) {
  if (!rawPhone) return [];
  // Handle multiple phones separated by / , ;
  const segments = String(rawPhone)
    .split(/[\/,;、或]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const keys = new Set();
  for (const seg of segments) {
    // Strip extension notes like ext. 123, #123, 分機
    const cleaned = seg.replace(/(?:ext\.?|分機|轉|x|#)\s*\d+$/i, '');
    let digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7) continue;

    // Remove leading country codes
    if (digits.startsWith('00886')) digits = digits.slice(5);
    else if (digits.startsWith('886') && digits.length >= 10) digits = digits.slice(3);
    else if (digits.startsWith('00852')) digits = digits.slice(5);
    else if (digits.startsWith('852') && digits.length >= 11) digits = digits.slice(3);
    else if (digits.startsWith('0086')) digits = digits.slice(4);
    else if (digits.startsWith('86') && digits.length >= 11) digits = digits.slice(2);

    // Strip leading trunk '0' for TW and CN area/mobile numbers
    if ((region === 'TW' || region === 'CN' || !region) && digits.startsWith('0') && digits.length >= 8) {
      digits = digits.slice(1);
    }

    if (digits.length >= 7) {
      keys.add(digits);
    }
    // For HK: handle 8-digit local numbers specifically
    if (region === 'HK' && digits.length === 8) {
      keys.add(digits);
    }
  }
  return [...keys];
}

export const HOTEL_OR_SOCIAL_HOSTS = new Set([
  'mandarinoriental.com',
  'fourseasons.com',
  'ritzcarlton.com',
  'shangri-la.com',
  'hyatt.com',
  'marriott.com',
  'hilton.com',
  'rosewoodhotels.com',
  'peninsula.com',
  'ihg.com',
  'accor.com',
  'kempinski.com',
  'waldorfastoria.com',
  'stregis.com',
  'sheraton.com',
  'westin.com',
  'fairmont.com',
  'langhamhotels.com',
  'bulgarihotels.com',
  'capellahotels.com',
  'facebook.com',
  'm.facebook.com',
  'instagram.com',
  'linktr.ee',
  'inline.app',
  'opentable.com',
  'opentable.hk',
  'opentable.com.tw',
  'sevenrooms.com',
  'chope.co',
  'tablecheck.com',
  'resy.com',
  'oddle.me',
  'm.me',
  'line.me',
  'lin.ee',
  'page.line.me',
  'dianping.com',
  'meituan.com',
  'openrice.com',
  'tripadvisor.com',
  'weibo.com',
  'xiaohongshu.com',
  'google.com',
  'maps.app.goo.gl',
  'goo.gl',
  'regenttaiwan.com',
  'grandvictoria.com.tw',
  'gvrb.com.tw',
  'caesarpark.com.tw',
  'bellavita.com.tw',
  'sites.google.com',
  'wordpress.com',
  'wixsite.com',
]);

export function extractNormalizedHost(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isSharedOrBlockedHost(host) {
  if (!host) return true;
  if (HOTEL_OR_SOCIAL_HOSTS.has(host)) return true;
  for (const blocked of HOTEL_OR_SOCIAL_HOSTS) {
    if (host.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

export function splitBrandAndBranch(name) {
  const s = String(name || '').trim();
  const m = s.match(/^(.*?)\s*[（(]([^（）()]+)[）)]\s*$/);
  if (m && m[1].trim().length >= 2) {
    return { base: m[1].trim(), branch: m[2].trim() };
  }
  return { base: s, branch: '' };
}

export function hasCjk(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

export function normalizeLatinText(text) {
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

/**
 * Canonicalize Wade-Giles / Taiwan postal / HK Cantonese romanizations toward a rough shared form.
 */
export function canonicalizeRomanizationToken(raw) {
  let t = normalizeLatinText(raw).replace(/\s+/g, '');
  if (!t) return '';

  // Specific Cantonese / HK / TW surname & common culinary word mappings
  const exactMap = {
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
    shun: 'shun',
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
    chen: 'chen',
    chao: 'zhao',
    cheng: 'zheng',
    chien: 'qian',
    chou: 'zhou',
    chu: 'zhu',
    chung: 'zhong',
    fan: 'fan',
    hsin: 'xin',
    hsing: 'xing',
    hu: 'hu',
    huang: 'huang',
    kao: 'gao',
    kuo: 'guo',
    kung: 'gong',
    lai: 'lai',
    liao: 'liao',
    lu: 'lu',
    mien: 'mian',
    niu: 'niu',
    pai: 'bai',
    pao: 'bao',
    pei: 'bei',
    peng: 'peng',
    shan: 'shan',
    shih: 'shi',
    shui: 'shui',
    ssu: 'si',
    sun: 'sun',
    sung: 'song',
    ta: 'da',
    tao: 'dao',
    tien: 'tian',
    ting: 'ding',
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
    wang: 'wang',
    wei: 'wei',
    wu: 'wu',
    yeh: 'ye',
    yen: 'yan',
    ying: 'ying',
    yu: 'yu',
    a: 'a',
    ah: 'a',
    chia: 'jia',
    nung: 'nong',
    jhen: 'zhen',
    cian: 'qian',
    ciao: 'qiao',
    syan: 'xian',
    syang: 'xiang',
    zai: 'zi',
    jhang: 'zhang',
    jheng: 'zheng',
    jhou: 'zhou',
    jhu: 'zhu',
    jhih: 'zhi',
    ciou: 'qiu',
    ceng: 'zeng',
    siao: 'xiao',
    syu: 'xu',
    siang: 'xiang',
    sin: 'xin',
    sih: 'shi',
    sui: 'shui',
    chun: 'chun',
    chuang: 'zhuang',
    yung: 'yong',
  };
  if (exactMap[t]) return exactMap[t];

  // Pattern substitutions (Wade-Giles -> Pinyin-like)
  t = t
    .replace(/^tzu\b/, 'zi')
    .replace(/^tz/, 'z')
    .replace(/^ts/, 'c')
    .replace(/^hs/, 'x')
    .replace(/^hsi/, 'xi')
    .replace(/^chih/, 'zhi')
    .replace(/^shih/, 'shi')
    .replace(/^ssu/, 'si')
    .replace(/^kuo/, 'guo')
    .replace(/^kuei/, 'gui')
    .replace(/^kung/, 'gong')
    .replace(/^tung/, 'dong')
    .replace(/^tang/, 'tang')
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

const SEMANTIC_WORD_MAP = [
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

function levenshtein(a, b) {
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

export function stringSimilarity(a, b) {
  const na = normalizeLatinText(a);
  const nb = normalizeLatinText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const charSim = 1 - levenshtein(na.replace(/\s+/g, ''), nb.replace(/\s+/g, '')) / Math.max(1, Math.max(na.replace(/\s+/g, '').length, nb.replace(/\s+/g, '').length));
  const ta = new Set(na.split(' ').filter(Boolean));
  const tb = new Set(nb.split(' ').filter(Boolean));
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  const jaccard = inter / Math.max(1, ta.size + tb.size - inter);
  const subBonus =
    maxLen >= 4 && (na.includes(nb) || nb.includes(na))
      ? Math.min(na.length, nb.length) / maxLen
      : 0;
  return Math.max(charSim, jaccard * 0.82, subBonus * 0.9);
}

const GENERIC_NAME_TOKENS = new Set([
  'restaurant', 'noodle', 'noodles', 'shop', 'kitchen', 'cafe', 'coffee', 'house',
  'seafood', 'roast', 'tea', 'dim', 'sum', 'bar', 'bistro', 'bakery', 'dining',
  'room', 'congee', 'porridge', 'rice', 'soup', 'hotpot', 'pot', 'bbq', 'grill',
  'sushi', 'ramen', 'deli', 'eatery', 'canteen', 'food', 'foods', 'palace', 'garden',
  'court', 'hall', 'pavilion', 'mansion', 'club', 'lounge', 'cantonese', 'chinese',
  'japanese', 'french', 'italian', 'taiwanese', 'hong', 'kong', 'the', 'and', 'of',
  'at', 'by', 'in', 'on', 'co', 'ltd', 'limited', 'hk', 'branch',
]);

/**
 * Compute similarity after stripping generic culinary and venue tokens so matches
 * like "Eng Kee Noodle Shop" vs "Tung Kee Noodle Shop" do not score artificially high.
 */
export function distinctiveNameSimilarity(a, b) {
  const baseA = splitBrandAndBranch(a).base;
  const baseB = splitBrandAndBranch(b).base;
  const stemA = normalizeLatinText(baseA).split(' ').filter((t) => t && !GENERIC_NAME_TOKENS.has(t));
  const stemB = normalizeLatinText(baseB).split(' ').filter((t) => t && !GENERIC_NAME_TOKENS.has(t));
  if (stemA.length >= 1 && stemB.length >= 1) {
    return stringSimilarity(stemA.join(' '), stemB.join(' '));
  }
  const fallback = stringSimilarity(baseA, baseB);
  return fallback >= 0.96 ? fallback : 0;
}


/**
 * Compute phonetic + semantic similarity in [0, 1] between a candidate Chinese restaurant name
 * and the upstream English / romanized restaurant name.
 */
export function computePhoneticScore(zhName, enName, pinyinFn) {
  const rawZh = String(zhName || '').trim();
  const rawEn = String(enName || '').trim();
  if (!rawZh || !rawEn) return { score: 0, isVerbatimLatin: false, exactPinyin: false };

  const zhBase = splitBrandAndBranch(rawZh).base;
  const enBase = splitBrandAndBranch(rawEn).base;
  const normZh = normalizeLatinText(zhBase);
  const normEn = normalizeLatinText(enBase);

  // Exact or near-exact Latin verbatim brand (e.g. Amber, JL STUDIO, RAW, T+T, Aventure.)
  if (!hasCjk(zhBase)) {
    const sim = normZh && normEn ? stringSimilarity(normZh, normEn) : 0;
    return { score: sim, isVerbatimLatin: sim >= 0.85, exactPinyin: false };
  }

  // Extract inline English part if Chinese name contains bilingual text (e.g., "頤宮 Le Palais")
  const latinPartsInZh = zhBase.match(/[A-Za-z][A-Za-z0-9&'\-.\s]{1,}/g) || [];
  let inlineLatinSim = 0;
  for (const lp of latinPartsInZh) {
    const s = stringSimilarity(lp, enBase);
    if (s > inlineLatinSim) inlineLatinSim = s;
  }
  if (inlineLatinSim >= 0.88) {
    return { score: Math.min(1, 0.92 + inlineLatinSim * 0.08), isVerbatimLatin: false, exactPinyin: false };
  }

  // Convert CJK portion to pinyin syllables using pinyin-pro
  const zhOnlyCjk = zhBase.replace(/[^\u4e00-\u9fff]/g, '');
  const zhSyllablesRaw = zhOnlyCjk
    ? pinyinFn(zhOnlyCjk, { toneType: 'none', type: 'array', nonZh: 'removed' })
    : [];
  const zhSyllables = zhSyllablesRaw
    .map((s) => String(s || '').toLowerCase().replace(/ü/g, 'u').replace(/[^a-z]/g, ''))
    .filter(Boolean);
  const zhCompact = zhSyllables.join('');

  const enTokensRaw = normEn.split(' ').filter(Boolean);
  const enCanonicalTokens = enTokensRaw.map(canonicalizeRomanizationToken).filter(Boolean);
  const enCompactRaw = enTokensRaw.join('');
  const enCompactCan = enCanonicalTokens.join('');

  // Exact pinyin string match (e.g. "劳松扁食店" -> "laosongbianshidian" == "Lao Song Bian Shi Dian")
  if (zhCompact && enCompactRaw && zhCompact === enCompactRaw) {
    return { score: 1.0, isVerbatimLatin: false, exactPinyin: true };
  }
  if (zhCompact && enCompactCan && zhCompact === enCompactCan) {
    return { score: 0.98, isVerbatimLatin: false, exactPinyin: true };
  }

  // Compact edit similarity (ignoring semantic suffixes like "Restaurant", "Kitchen")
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
    // Also check prefix match (e.g. "Mi Yuan Tzu" inside "Mi Yuan Tzu Steamed Glutinous Rice")
    if (cand.startsWith(zhCompact) && zhCompact.length >= 4) {
      const pSim = Math.max(0.75, zhCompact.length / cand.length + 0.15);
      if (pSim > bestCompactSim) bestCompactSim = Math.min(0.95, pSim);
    }
    if (zhCompact.startsWith(cand) && cand.length >= 4) {
      const pSim = Math.max(0.72, cand.length / zhCompact.length + 0.15);
      if (pSim > bestCompactSim) bestCompactSim = Math.min(0.92, pSim);
    }
  }

  // Syllable/token overlap (handles Wade-Giles & Cantonese variations)
  let tokenMatches = 0;
  const matchedZhIdx = new Set();
  for (let i = 0; i < enTokensRaw.length; i++) {
    const etRaw = enTokensRaw[i];
    const etCan = enCanonicalTokens[i];
    if (etRaw.length < 2 && etRaw !== 'a') continue;

    // 1. Direct or canonical syllable match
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
    // 2. Joined syllable match (e.g. "Laosong" -> "lao" + "song")
    if (!matched && etCan.length >= 4) {
      for (let j = 0; j < zhSyllables.length - 1; j++) {
        const pair = zhSyllables[j] + zhSyllables[j + 1];
        const pairCan = canonicalizeRomanizationToken(zhSyllables[j]) + canonicalizeRomanizationToken(zhSyllables[j + 1]);
        if (pair === etRaw || pairCan === etCan || (pair.length >= 5 && levenshtein(pair, etCan) <= 1)) {
          tokenMatches += 1.4;
          matched = true;
          break;
        }
      }
    }
    // 3. Semantic food/suffix match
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

  // Handle combined English phrases (e.g., "hot pot", "dim sum")
  for (const entry of SEMANTIC_WORD_MAP) {
    if (entry.en.some((p) => p.includes(' ') && normEn.includes(p)) && entry.zh.some((kw) => zhBase.includes(kw))) {
      tokenMatches += 0.9;
    }
  }

  const totalUnits = Math.max(
    1,
    Math.min(Math.max(enTokensRaw.length, zhSyllables.length), enTokensRaw.length + 1)
  );
  // Boost coverage when all non-stop English words match or all CJK syllables match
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

const CORPORATE_LEGAL_RE =
  /(股份有限公司|有限公司|責任公司|有限责任公司|企业社|企業社|實業社|实业社|控股集團|控股集团|餐飲集團|餐饮集团|\bLIMITED\b|\bLTD\.?\b|\bHOLDINGS?\b|\bCORP\.?\b|\bINC\.?\b|\bCO\.,?\s*LTD\b)/i;

const GENERIC_NON_RESTAURANT_RE =
  /^(首頁|首页|官網|官网|官方網站|官方网站|線上訂位|在线订位|預約|预约|菜單|菜单|聯絡我們|联系我们|關於我們|关于我们|home|welcome|menu|reservation|index|403|404|error|access denied|just a moment|attention required|cloudflare|loading|untitled)$/i;

const LUXURY_HOTEL_OR_MALL_BRANDS = [
  { zh: ['君品酒店', '君品大酒店', '君品飯店'], en: ['palais de chine'] },
  { zh: ['文華東方', '文华东方'], en: ['mandarin oriental'] },
  { zh: ['四季酒店', '四季飯店'], en: ['four seasons'] },
  { zh: ['半島酒店', '半岛酒店'], en: ['peninsula'] },
  { zh: ['麗思卡爾頓', '丽思卡尔顿', '麗緻'], en: ['ritz-carlton', 'ritz carlton'] },
  { zh: ['柏悅酒店', '柏悦酒店'], en: ['park hyatt'] },
  { zh: ['君悅酒店', '君悦酒店'], en: ['grand hyatt'] },
  { zh: ['香格里拉', '遠東國際大飯店'], en: ['shangri-la', 'shangri la'] },
  { zh: ['萬豪酒店', '万豪酒店'], en: ['marriott'] },
  { zh: ['希爾頓', '希尔顿'], en: ['hilton'] },
  { zh: ['喜來登', '喜来登'], en: ['sheraton'] },
  { zh: ['威斯汀'], en: ['westin'] },
  { zh: ['瑞吉酒店'], en: ['st. regis', 'st regis'] },
  { zh: ['瑰麗酒店', '瑰丽酒店'], en: ['rosewood'] },
  { zh: ['華爾道夫', '华尔道夫'], en: ['waldorf'] },
  { zh: ['晶華酒店'], en: ['regent'] },
  { zh: ['大倉久和'], en: ['okura'] },
  { zh: ['台北101', '台北一零一', 'taipei 101'], en: ['101'] },
  { zh: ['新光三越'], en: ['shin kong'] },
  { zh: ['微風廣場', '微風南山', '微風信義'], en: ['breeze'] },
  { zh: ['正大中心'], en: ['cp center'] },
  { zh: ['置地廣場', '置地广场'], en: ['landmark'] },
  { zh: ['國際金融中心'], en: ['ifc'] },
  { zh: ['海港城'], en: ['harbour city'] },
  { zh: ['太古廣場', '太古广场'], en: ['pacific place'] },
  { zh: ['寶麗廣場', '宝丽广场'], en: ['bellavita'] },
  { zh: ['圓山大飯店'], en: ['grand hotel'] },
  { zh: ['國賓大飯店'], en: ['ambassador'] },
];

const CORPORATE_GROUP_RE =
  /(飲食集團|饮食集团|餐飲集團|餐饮集团|投資集團|投资集团|管理集團|管理集团|酒店集團|酒店集团|商業集團|商业集团|集團$|集团$)/;

const SEO_OR_AWARD_SLOGAN_RE =
  /(米其林|米芝蓮|米芝莲|三星餐廳|三星餐厅|二星餐廳|二星餐厅|一星餐廳|一星餐厅|必比登|入選餐廳|入选餐厅|好吃|款待|驚喜|惊喜|推薦餐廳|推荐餐厅|美食指南|預約系統|预约系统)/;

const GENERIC_CUISINE_OR_VENUE_RE =
  /^(?:台北|臺北|台中|臺中|台南|臺南|高雄|新竹|新北|台灣|臺灣|香港|澳門|上海|北京|廣州|广州|深圳|成都|杭州|南京|廈門|厦门|蘇州|苏州|福州|法國|法国|日本|義大利|意大利|中國|中国|粵式|粤式|法式|日式|中式|台式|臺式|港式|川式|湘式|滬式|沪式|意式|歐式|欧式|現代|现代|當代|当代|時尚|时尚|創意|创意|創新|创新|精緻|精致|高級|高级|頂級|顶级|正宗|傳統|传统|經典|经典|特色|地道|風味|风味|蔬食|素食|海鮮|海鲜|無菜單|无菜单|私房|懷石|怀石|鐵板燒|铁板烧|燒肉|烧肉|火鍋|火锅|麵食|面食|小吃|點心|点心|茶樓|茶楼|酒樓|酒楼|酒家|餐廳|餐厅|餐館|餐馆|料理|小館|小馆|食堂|餐酒館|餐酒馆|私廚|私厨|茶室|咖啡廳|咖啡厅|飯店|饭店|酒店|餐飲|餐饮)+$/;

const GENERIC_ZH_SUFFIX_FOR_LATIN_RE =
  /^(餐廳|餐厅|餐館|餐馆|料理|餐飲|餐饮|飯店|饭店|酒店|酒樓|酒楼|小館|小馆|食堂|茶室|咖啡廳|咖啡厅|分店|台北店|高雄店|台中店|香港店|上海店|北京店|深圳店|廣州店|台灣|臺灣|香港|台北|台中|高雄|上海|北京|官網|官网)$/;

export function isCorporateOrNoiseName(zhName, enName) {
  const clean = String(zhName || '').trim();
  if (!clean) return 'empty';
  if (clean.length > 48) return 'too_long';
  if (GENERIC_NON_RESTAURANT_RE.test(clean)) return 'generic_title';
  if (CORPORATE_LEGAL_RE.test(clean)) return 'corporate_legal';
  if (CORPORATE_GROUP_RE.test(clean)) return 'corporate_group';
  if (SEO_OR_AWARD_SLOGAN_RE.test(clean)) return 'seo_or_award_slogan';
  if (/just a moment|attention required|access denied|403 forbidden|404 not found|cloudflare|verify you are human|captcha|enable javascript/i.test(clean)) {
    return 'waf_or_error';
  }
  const strippedForGeneric = clean.replace(/[\s\-·•｜|()（）,，、。./]+/g, '');
  if (strippedForGeneric && GENERIC_CUISINE_OR_VENUE_RE.test(strippedForGeneric)) {
    return 'generic_cuisine_or_venue';
  }
  const cjkOnly = clean.replace(/[^\u4e00-\u9fff]/g, '');
  if (
    /[A-Za-z]{2,}/.test(clean) &&
    cjkOnly &&
    (GENERIC_ZH_SUFFIX_FOR_LATIN_RE.test(cjkOnly) || GENERIC_CUISINE_OR_VENUE_RE.test(cjkOnly))
  ) {
    return 'latin_brand_with_generic_zh_suffix';
  }
  const enLower = String(enName || '').toLowerCase();
  for (const h of LUXURY_HOTEL_OR_MALL_BRANDS) {
    if (h.zh.some((kw) => clean.includes(kw)) && !h.en.some((ew) => enLower.includes(ew))) {
      // Allow if candidate ALSO contains distinct restaurant name chars beyond the hotel name? No, safer to reject hotel-only titles!
      const stripped = h.zh.reduce((acc, kw) => acc.replaceAll(kw, ''), clean).replace(/[\s\-·•｜|()（）]/g, '');
      if (stripped.length <= 2) return 'hotel_or_mall_name';
    }
  }
  return null;
}

function extractRoadTokens(address) {
  const norm = normalizeLatinText(address);
  const nums = norm.match(/\b\d{1,5}\b/g) || [];
  const words = norm
    .split(' ')
    .filter((w) => w.length >= 4 && !['road', 'street', 'lane', 'alley', 'floor', 'section', 'district', 'city', 'region', 'taiwan', 'hong', 'kong', 'china', 'chinese', 'mainland', 'province', 'municipality', 'building', 'tower', 'centre', 'center', 'plaza', 'avenue', 'boulevard'].includes(w));
  return { nums: new Set(nums), words: new Set(words) };
}

export function computeAddressOverlap(addrA, addrB) {
  if (!addrA || !addrB) return { numMatch: false, roadMatch: false, score: 0 };
  const a = extractRoadTokens(addrA);
  const b = extractRoadTokens(addrB);
  let numMatch = false;
  for (const n of a.nums) {
    if (b.nums.has(n) && n.length >= 2) {
      numMatch = true;
      break;
    }
  }
  let wordHits = 0;
  for (const w of a.words) {
    if (b.words.has(w)) wordHits++;
  }
  const roadMatch = wordHits >= 1;
  return {
    numMatch,
    roadMatch,
    score: (numMatch ? 0.5 : 0) + Math.min(0.5, wordHits * 0.25),
  };
}

/**
 * Clean extracted Chinese restaurant name from HTML titles / OpenGraph / FEHD / OSM.
 */
export function cleanCandidateZhName(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/我鳥/g, '鵝')
    .replace(/^[「『【《"'\s]+|[」』】》"'\s]+$/g, '')
    .trim();
}

/**
 * Anti-Hallucination Scoring Gate.
 * Evaluates a candidate Chinese restaurant name against a Michelin RestaurantRecord.
 */
export function evaluateZhCandidate(restaurant, candidate, pinyinFn) {
  const region = regionFromCountry(restaurant.country);
  const zhName = cleanCandidateZhName(candidate.zhName);
  if (!hasCjk(zhName)) {
    return { accepted: false, status: 'rejected', score: 0, reason: 'no_cjk', evidence: 'no_cjk' };
  }

  const noise = isCorporateOrNoiseName(zhName, restaurant.nameEn);
  if (noise) {
    return { accepted: false, status: 'rejected', score: 0, reason: noise, evidence: `rejected:${noise}` };
  }

  if (
    candidate.source === 'hk_fehd' &&
    /(?:酒吧|夜總會|卡拉OK)$/.test(zhName) &&
    !/\b(bar|pub|lounge|club|tavern)\b/i.test(restaurant.nameEn)
  ) {
    return {
      accepted: false,
      status: 'rejected',
      score: 0,
      reason: 'bar_venue_mismatch',
      evidence: 'rejected:bar_venue_mismatch',
    };
  }

  const zhOnlyCjk = zhName.replace(/[^\u4e00-\u9fff]/g, '');
  const enCompactLen = normalizeLatinText(splitBrandAndBranch(restaurant.nameEn).base).replace(/\s+/g, '').length;

  const restPhoneKeys = new Set(normalizePhoneKeys(restaurant.phone, region));
  const candPhoneKeys = normalizePhoneKeys(candidate.phone, region);
  const phoneMatch = candPhoneKeys.some((k) => restPhoneKeys.has(k));

  const restHost = extractNormalizedHost(restaurant.websiteUrl);
  const candHost = extractNormalizedHost(candidate.website);
  const websiteDomainMatch =
    Boolean(restHost) &&
    Boolean(candHost) &&
    !isSharedOrBlockedHost(restHost) &&
    (restHost === candHost || restHost.endsWith(`.${candHost}`) || candHost.endsWith(`.${restHost}`));

  const phonetic = computePhoneticScore(zhName, restaurant.nameEn, pinyinFn);

  let distanceMeters = null;
  if (
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng) &&
    Number.isFinite(restaurant.lat) &&
    Number.isFinite(restaurant.lng)
  ) {
    distanceMeters = Math.round(haversineMeters(restaurant.lat, restaurant.lng, candidate.lat, candidate.lng));
  }

  const addrOverlap = candidate.addressEn
    ? computeAddressOverlap(restaurant.addressEn, candidate.addressEn)
    : { numMatch: false, roadMatch: false, score: 0 };

  const fullSim = candidate.enHintSim ?? 0;
  const stemSim = candidate.enHintStemSim ?? candidate.enHintSim ?? 0;
  const wikiStemOk = (candidate.enHintStemSim ?? candidate.enHintSim ?? 1) >= 0.85;

  let score = 0;
  const reasons = [];

  const isSharedPhone = Boolean(candidate.isSharedPhone);
  const isHotelAddr = Boolean(candidate.isHotelAddress);

  if (phoneMatch && !isSharedPhone) {
    score += 55;
    reasons.push('phone_match');
    if (distanceMeters !== null && distanceMeters <= 100) {
      score += 15;
      reasons.push('phone_colocated');
    } else if (
      (candidate.source === 'tw_tourism_7779' || candidate.source === 'tw_tainan_open') &&
      !isHotelAddr &&
      (distanceMeters === null || distanceMeters <= 500 || phonetic.score >= 0.35)
    ) {
      score += 25;
      reasons.push('unique_phone_tw');
    }
  } else if (phoneMatch && isSharedPhone) {
    reasons.push('shared_phone_ignored');
  }
  if (candidate.crossLayerMatch) {
    score += 65;
    reasons.push('cross_layer_corroborated');
  }
  if (websiteDomainMatch) {
    score += 45;
    reasons.push('domain_match');
  }
  if (candidate.source === 'wikipedia') {
    if (candidate.enHintMatch && wikiStemOk) {
      score += 85;
      reasons.push(`wiki_en_sim=${candidate.enHintSim?.toFixed(2) ?? '1.00'}`);
    } else if (phonetic.score >= 0.8) {
      score += 52;
      reasons.push('wiki_star_bipartite');
    }
  }
  if (
    candidate.source === 'wikidata' &&
    candidate.enHintSim >= 0.88 &&
    (candidate.enHintStemSim ?? candidate.enHintSim) >= 0.85 &&
    (distanceMeters === null || distanceMeters <= 450)
  ) {
    score += 68;
    reasons.push(`wikidata_en_sim=${candidate.enHintSim.toFixed(2)}`);
    if (distanceMeters !== null && distanceMeters > 150 && distanceMeters <= 450) {
      score += 12;
      reasons.push(`dist=${distanceMeters}m`);
    }
  }
  if (candidate.source === 'hk_fehd') {
    if (fullSim >= 0.65 && (addrOverlap.roadMatch || addrOverlap.numMatch)) {
      if (stemSim >= 0.92) {
        score += 70;
        reasons.push(`fehd_stem_exact=${stemSim.toFixed(2)}`);
      } else if (stemSim >= 0.85) {
        score += 68;
        reasons.push(`fehd_stem_sim=${stemSim.toFixed(2)}`);
      } else if (stemSim >= 0.72 && addrOverlap.numMatch && addrOverlap.roadMatch) {
        score += 55;
        reasons.push(`fehd_stem_addr=${stemSim.toFixed(2)}`);
      }
    }
  }
  if (
    candidate.source === 'osm_overpass' &&
    candidate.osmEnNameSim >= 0.88 &&
    (candidate.osmEnStemSim ?? candidate.osmEnNameSim) >= 0.85 &&
    distanceMeters !== null &&
    distanceMeters <= 150
  ) {
    score += 68;
    reasons.push(`osm_en_tag=${candidate.osmEnNameSim.toFixed(2)}`);
  }
  const addrNumCorroborated =
    Boolean(candidate.houseNumberMatch) &&
    distanceMeters !== null &&
    distanceMeters <= 60 &&
    !isHotelAddr &&
    (phonetic.score >= 0.35 || (candidate.osmEnNameSim ?? 0) >= 0.7);
  if (candidate.source === 'osm_overpass' && addrNumCorroborated) {
    score += 60;
    reasons.push('osm_addr_num');
  }
  if (addrOverlap.numMatch && addrOverlap.roadMatch) {
    score += 25;
    reasons.push('addr_exact_road_num');
  } else if (addrOverlap.roadMatch) {
    score += 12;
    reasons.push('addr_road');
  }

  // Phonetic contribution
  if (phonetic.exactPinyin) {
    score += 38;
    reasons.push(`pinyin_exact=${phonetic.score.toFixed(2)}`);
  } else if (phonetic.score >= 0.72) {
    score += 32;
    reasons.push(`phonetic=${phonetic.score.toFixed(2)}`);
  } else if (phonetic.score >= 0.5) {
    score += 18;
    reasons.push(`phonetic=${phonetic.score.toFixed(2)}`);
  } else if (phonetic.score >= 0.35) {
    score += 8;
    reasons.push(`phonetic=${phonetic.score.toFixed(2)}`);
  }

  // Geo + Phonetic Lock (for spatial open-data layers; guarded against short-name collisions)
  if (
    (candidate.source === 'osm_overpass' ||
      candidate.source === 'tw_tourism_7779' ||
      candidate.source === 'tw_tainan_open' ||
      candidate.source === 'wikidata') &&
    zhOnlyCjk.length >= 2 &&
    enCompactLen >= 4 &&
    distanceMeters !== null
  ) {
    if (distanceMeters <= 150 && phonetic.exactPinyin) {
      score += 30;
      reasons.push('geo_pinyin_lock');
    } else if (distanceMeters <= 80 && phonetic.score >= 0.78) {
      score += 26;
      reasons.push('geo_phonetic_lock');
    }
  }

  // Official website own-page bonus (non-JSON-LD meta/title ALWAYS requires phonetic >= 0.50 to reach 80)
  if (candidate.source === 'official_website') {
    score += candidate.isJsonLd ? 35 : 20;
    reasons.push(candidate.isJsonLd ? 'own_site_jsonld' : 'own_site_meta');
  }

  // Distance scoring / veto
  if (distanceMeters !== null) {
    if (distanceMeters <= 50) {
      score += 22;
      reasons.push(`dist=${distanceMeters}m`);
    } else if (distanceMeters <= 150) {
      score += 12;
      reasons.push(`dist=${distanceMeters}m`);
    } else if (distanceMeters <= 400) {
      reasons.push(`dist=${distanceMeters}m`);
    } else if (
      distanceMeters > 600 &&
      !(phoneMatch && !isSharedPhone) &&
      !websiteDomainMatch &&
      candidate.source !== 'wikipedia'
    ) {
      score -= 40;
      reasons.push(`dist_veto=${distanceMeters}m`);
    }
  }

  const cappedScore = Math.max(0, Math.min(100, Math.round(score)));

  // Hard verification anchors — prevent blind spatial/name hallucinations!
  const strongAnchor =
    Boolean(candidate.crossLayerMatch) ||
    (candidate.source === 'wikipedia' && ((candidate.enHintMatch && wikiStemOk) || phonetic.score >= 0.8)) ||
    (candidate.source === 'wikidata' &&
      candidate.enHintSim >= 0.88 &&
      (candidate.enHintStemSim ?? candidate.enHintSim) >= 0.85 &&
      (distanceMeters === null || distanceMeters <= 450)) ||
    (candidate.source === 'hk_fehd' &&
      fullSim >= 0.65 &&
      (addrOverlap.roadMatch || addrOverlap.numMatch) &&
      (stemSim >= 0.85 || (stemSim >= 0.72 && addrOverlap.numMatch && addrOverlap.roadMatch))) ||
    (candidate.source === 'osm_overpass' &&
      candidate.osmEnNameSim >= 0.88 &&
      (candidate.osmEnStemSim ?? candidate.osmEnNameSim) >= 0.85 &&
      distanceMeters !== null &&
      distanceMeters <= 150) ||
    (candidate.source === 'osm_overpass' && addrNumCorroborated) ||
    (phoneMatch &&
      !isSharedPhone &&
      (distanceMeters === null || distanceMeters <= 600 || phonetic.score >= 0.35)) ||
    (websiteDomainMatch && candidate.source !== 'official_website' && (phonetic.score >= 0.35 || candidate.isJsonLd)) ||
    (candidate.source === 'official_website' && websiteDomainMatch && (candidate.isJsonLd || phonetic.score >= 0.5)) ||
    (distanceMeters !== null &&
      distanceMeters <= 150 &&
      zhOnlyCjk.length >= 2 &&
      enCompactLen >= 4 &&
      (phonetic.exactPinyin || (distanceMeters <= 80 && phonetic.score >= 0.78)));

  if (cappedScore >= 80 && strongAnchor) {
    const status =
      candidate.source === 'wikipedia' ||
      candidate.source === 'hk_fehd' ||
      candidate.source === 'tw_tourism_7779' ||
      candidate.source === 'tw_tainan_open' ||
      candidate.crossLayerMatch
        ? 'verified_official'
        : 'auto_high_conf';
    return {
      accepted: true,
      status,
      score: cappedScore,
      zhName,
      distanceMeters,
      phoneticScore: phonetic.score,
      evidence: reasons.join('; '),
    };
  }

  if (cappedScore >= 55) {
    return {
      accepted: false,
      status: 'needs_review',
      score: cappedScore,
      zhName,
      distanceMeters,
      phoneticScore: phonetic.score,
      reason: strongAnchor ? 'score_below_80' : 'missing_strong_anchor',
      evidence: reasons.join('; '),
    };
  }

  return {
    accepted: false,
    status: 'rejected',
    score: cappedScore,
    zhName,
    distanceMeters,
    phoneticScore: phonetic.score,
    reason: 'score_too_low',
    evidence: reasons.join('; '),
  };
}

/**
 * Exact Maximum-Weight Rectangular Bipartite Matching using Hungarian (Kuhn-Munkres) algorithm.
 * Input: weights[i][j] >= 0 matrix of size N x M.
 * Returns array of matches [{ row, col, weight }] maximizing total weight.
 */
export function solveBipartiteMatching(weights) {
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

  // Convert max-weight to min-cost for Hungarian algorithm (1-indexed arrays)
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

  const matches = [];
  for (let j = 1; j <= size; j++) {
    const i = p[j];
    if (i >= 1 && i <= nRows && j >= 1 && j <= nCols) {
      const w = weights[i - 1][j - 1];
      if (w > 0) {
        matches.push({ row: i - 1, col: j - 1, weight: w });
      }
    }
  }
  return matches.sort((a, b) => b.weight - a.weight);
}

/**
 * Parse raw pasted official Chinese restaurant list into clean unique names.
 */
export function parseOfficialChineseListText(rawText) {
  const seen = new Set();
  const out = [];
  const lines = String(rawText || '')
    .split(/[\r\n]+|[,，、;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (let item of lines) {
    // Strip bullets, numbering, circled numbers, markdown, trailing star/award tags
    item = item
      .replace(/^[\s*\-•·‧▪▸>]+/, '')
      .replace(/^\d{1,3}[\.\)、]\s*/, '')
      .replace(/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]+\s*/, '')
      .replace(/^\[\d{1,3}\]\s*/, '')
      .replace(/[★⭐☆🌱🍃]/g, '')
      .replace(/\s*(三星|二星|一星|米其林三星|米其林二星|米其林一星|米其林綠星|米芝蓮三星|米芝蓮二星|米芝蓮一星|必比登推介|必比登|新入選|入選餐廳|新上榜|蟬聯|晉升|升級)\s*$/g, '')
      .replace(/\s*[-–—|｜]\s*(粵菜|臺灣菜|台灣菜|川菜|小吃|麵食|法國菜|時尚.*|創新.*|日本菜|壽司|素食|海鮮)\s*$/, '')
      .trim();

    if (!item || item.length < 1 || item.length > 60) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export const BRANCH_SUFFIX_ZH_MAP = {
  chaoyang: '朝陽',
  xinyi: '信義',
  daan: '大安',
  'da an': '大安',
  zhongshan: '中山',
  songshan: '松山',
  datong: '大同',
  wanhua: '萬華',
  yonghe: '永和',
  banqiao: '板橋',
  central: '中環',
  'causeway bay': '銅鑼灣',
  'wan chai': '灣仔',
  'tsim sha tsui': '尖沙咀',
  'mong kok': '旺角',
  'admiralty': '金鐘',
  huangpu: '黃浦',
  jingaan: '靜安',
  "jing'an": '靜安',
  xuhui: '徐匯',
  changning: '長寧',
  pudong: '浦東',
  futian: '福田',
  nanshan: '南山',
  luohu: '羅湖',
  tianhe: '天河',
  yuexiu: '越秀',
  haizhu: '海珠',
  xihu: '西湖',
  siming: '思明',
  'xinyuan south road': '新源南路',
  minhang: '閔行',
  puxi: '浦西',
  hongkou: '虹口',
  yangpu: '楊浦',
  baoshan: '寶山',
  songjiang: '松江',
  putuo: '普陀',
  dongcheng: '東城',
  xicheng: '西城',
  haidian: '海淀',
  fengtai: '豐台',
  shunyi: '順義',
  liwan: '荔灣',
  baiyun: '白雲',
  panyu: '番禺',
  baoan: '寶安',
  longhua: '龍華',
  jiaojiang: '椒江',
  linhai: '臨海',
  jinjiang: '錦江',
  wuhou: '武侯',
  qingyang: '青羊',
  gaoxin: '高新',
  shangcheng: '上城',
  gongshu: '拱墅',
  binjiang: '濱江',
  gulou: '鼓樓',
  qinhuai: '秦淮',
  jianye: '建鄴',
  xuanwu: '玄武',
  gusu: '姑蘇',
  huli: '湖里',
  taijiang: '台江',
  cangshan: '倉山',
  'sheung wan': '上環',
  'north point': '北角',
  jordan: '佐敦',
  'kowloon bay': '九龍灣',
  'sha tin': '沙田',
  'tai wai': '大圍',
  'yuen long': '元朗',
  'kwun tong': '觀塘',
  'quarry bay': '鰂魚涌',
  'hung hom': '紅磡',
  'sham shui po': '深水埗',
  'prince edward': '太子',
  'yau ma tei': '油麻地',
  'happy valley': '跑馬地',
  'tin hau': '天后',
  'sai ying pun': '西營盤',
  'kennedy town': '堅尼地城',
  shilin: '士林',
  beitou: '北投',
  neihu: '內湖',
  nangang: '南港',
  wenshan: '文山',
  xinzhuang: '新莊',
  sanchong: '三重',
  zhonghe: '中和',
  xitun: '西屯',
  nantun: '南屯',
  beitun: '北屯',
  zuoying: '左營',
  lingya: '苓雅',
  qianjin: '前金',
  gushan: '鼓山',
  sanmin: '三民',
  anping: '安平',
};
