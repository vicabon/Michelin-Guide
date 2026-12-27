import { GoogleGenAI } from '@google/genai';
import type {
  ApiSettings,
  AuditSource,
  DeepAuditReport,
  LivePlaceMatch,
  RestaurantRecord,
} from '../types/michelin';
import { COUNTRY_PLACES_LANG, DEFAULT_GEMINI_MODEL, PRIORITY_CITY_CONFIG } from '../lib/constants';
import { sanitizeHttpUrl } from '../lib/michelinUrl';

const DEEP_AUDIT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'bilingualIdentity',
    'tasteAuthenticity',
    'signaturesVsTraps',
    'liveHoursAndClosures',
    'bookingAndWaiting',
    'actualSpending',
    'hiddenThresholds',
  ],
  properties: {
    bilingualIdentity: {
      type: 'object',
      required: [
        'localName',
        'englishName',
        'localAddress',
        'englishAddress',
        'localCuisine',
        'englishCuisine',
        'recommendedDishes',
      ],
      properties: {
        localName: { type: 'string' },
        englishName: { type: 'string' },
        localAddress: { type: 'string' },
        englishAddress: { type: 'string' },
        localCuisine: { type: 'string' },
        englishCuisine: { type: 'string' },
        recommendedDishes: {
          type: 'array',
          items: {
            type: 'object',
            required: ['local', 'english', 'sourceTag'],
            properties: {
              local: { type: 'string' },
              english: { type: 'string' },
              sourceTag: { type: 'string', enum: ['michelin_inspector', 'recent_diners'] },
            },
          },
        },
      },
    },
    tasteAuthenticity: {
      type: 'object',
      required: [
        'windowLabel',
        'stabilityVerdict',
        'chefOrRecipeChanges',
        'portionStability',
        'seasoningAndDoneness',
        'summary',
        'confidence',
      ],
      properties: {
        windowLabel: { type: 'string' },
        stabilityVerdict: {
          type: 'string',
          enum: ['stable', 'mixed', 'declining', 'insufficient_data'],
        },
        chefOrRecipeChanges: { type: 'string' },
        portionStability: { type: 'string' },
        seasoningAndDoneness: { type: 'string' },
        summary: { type: 'string' },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
    signaturesVsTraps: {
      type: 'object',
      required: ['mustOrder', 'recurringComplaints', 'confidence'],
      properties: {
        mustOrder: {
          type: 'array',
          items: {
            type: 'object',
            required: ['nameLocal', 'nameEn', 'why'],
            properties: {
              nameLocal: { type: 'string' },
              nameEn: { type: 'string' },
              why: { type: 'string' },
            },
          },
        },
        recurringComplaints: {
          type: 'array',
          items: {
            type: 'object',
            required: ['issue', 'frequency', 'detail'],
            properties: {
              issue: { type: 'string' },
              frequency: { type: 'string', enum: ['often', 'occasional'] },
              detail: { type: 'string' },
            },
          },
        },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
    liveHoursAndClosures: {
      type: 'object',
      required: [
        'regularHours',
        'lunchBreak',
        'lastOrder',
        'flexibleClosureRisk',
        'quickCheckAdvice',
        'confidence',
      ],
      properties: {
        regularHours: { type: 'array', items: { type: 'string' } },
        lunchBreak: { type: 'string' },
        lastOrder: { type: 'string' },
        flexibleClosureRisk: { type: 'string' },
        quickCheckAdvice: { type: 'string' },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
    bookingAndWaiting: {
      type: 'object',
      required: [
        'bookingMode',
        'bookingPlatforms',
        'walkInPolicy',
        'gracePeriod',
        'cancellationPolicy',
        'confidence',
      ],
      properties: {
        bookingMode: { type: 'string' },
        bookingPlatforms: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              url: { type: 'string' },
            },
          },
        },
        walkInPolicy: { type: 'string' },
        gracePeriod: { type: 'string' },
        cancellationPolicy: { type: 'string' },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
    actualSpending: {
      type: 'object',
      required: [
        'currency',
        'lunchRange',
        'dinnerRange',
        'taxAndServiceNote',
        'evidenceBasis',
        'confidence',
      ],
      properties: {
        currency: { type: 'string' },
        lunchRange: { type: 'string' },
        dinnerRange: { type: 'string' },
        taxAndServiceNote: { type: 'string' },
        evidenceBasis: { type: 'string' },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
    hiddenThresholds: {
      type: 'object',
      required: [
        'minSpend',
        'serviceCharge',
        'corkageFee',
        'diningTimeLimit',
        'paymentMethods',
        'otherRules',
        'confidence',
      ],
      properties: {
        minSpend: { type: 'string' },
        serviceCharge: { type: 'string' },
        corkageFee: { type: 'string' },
        diningTimeLimit: { type: 'string' },
        paymentMethods: { type: 'string' },
        otherRules: { type: 'string' },
        confidence: {
          type: 'string',
          enum: ['verified_official', 'reported_by_diners', 'not_found'],
        },
      },
    },
  },
} as const;

export function extractCitationsFromInteraction(interaction: unknown): AuditSource[] {
  const seen = new Set<string>();
  const out: AuditSource[] = [];

  const pushSource = (title: string, rawUrl: string | undefined, kind: AuditSource['kind']) => {
    const clean = sanitizeHttpUrl(rawUrl);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      title: (title || clean).trim().slice(0, 80),
      url: clean,
      kind,
    });
  };

  if (!interaction || typeof interaction !== 'object') return out;
  const steps = (interaction as { steps?: Array<Record<string, unknown>> }).steps;
  if (!Array.isArray(steps)) return out;

  for (const step of steps) {
    if (step.type === 'google_maps_result' && Array.isArray(step.result)) {
      for (const r of step.result as Array<{ places?: Array<{ name?: string; url?: string }> }>) {
        if (!Array.isArray(r.places)) continue;
        for (const p of r.places) {
          pushSource(p.name ? `Google Maps · ${p.name}` : 'Google Maps 地點', p.url, 'maps');
        }
      }
    } else if (step.type === 'url_context_result' && Array.isArray(step.result)) {
      for (const r of step.result as Array<{ url?: string; status?: string }>) {
        if (r.status === 'success' && r.url) {
          pushSource('官網／訂位頁讀取驗證', r.url, 'official');
        }
      }
    } else if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const part of step.content as Array<{ annotations?: Array<Record<string, unknown>> }>) {
        if (!Array.isArray(part.annotations)) continue;
        for (const ann of part.annotations) {
          if (ann.type === 'place_citation' && typeof ann.url === 'string') {
            pushSource(
              typeof ann.name === 'string' ? `Google Maps · ${ann.name}` : 'Google Maps 引用',
              ann.url,
              'maps'
            );
          } else if (ann.type === 'url_citation' && typeof ann.url === 'string') {
            pushSource(
              typeof ann.title === 'string' && ann.title.trim() ? ann.title : '網頁檢索引用',
              ann.url,
              'search'
            );
          }
        }
      }
    }
  }

  return out;
}

function getNinetyDayWindow(): { today: string; ninetyDaysAgo: string } {
  const now = new Date();
  const past = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  return {
    today: now.toISOString().slice(0, 10),
    ninetyDaysAgo: past.toISOString().slice(0, 10),
  };
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/paid tier|billing|403|PERMISSION_DENIED/i.test(raw)) {
    return `權限或方案限制：Gemini Grounding（Google Maps / Search）需於 AI Studio 開通 Paid Tier（內含每月各 5,000 次免費額度）。原始訊息：${raw}`;
  }
  if (/API_KEY_INVALID|401|400.*key/i.test(raw)) {
    return `Gemini API Key 無效或受 Referrer 限制阻擋。原始訊息：${raw}`;
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return `Gemini API 配額已達上限或請求過快，請稍後再試。原始訊息：${raw}`;
  }
  return raw;
}

export async function runDeepAntiTrapAudit(
  settings: ApiSettings,
  restaurant: RestaurantRecord,
  livePlace: LivePlaceMatch | null,
  onProgress?: (step: 1 | 2 | 3 | 4, message: string) => void
): Promise<DeepAuditReport> {
  if (!settings.geminiApiKey.trim()) {
    throw new Error('尚未設定 Gemini API Key。請先至右上角「設定」填入受限制的金鑰。');
  }

  const ai = new GoogleGenAI({ apiKey: settings.geminiApiKey.trim() });
  const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;
  const { today, ninetyDaysAgo } = getNinetyDayWindow();

  const cityCfg = restaurant.cityKey ? PRIORITY_CITY_CONFIG[restaurant.cityKey] : undefined;
  const fallbackLang = COUNTRY_PLACES_LANG[restaurant.country];
  const localLangName = cityCfg?.localLangName ?? fallbackLang?.localLangName ?? '當地語言';
  const localKeywords = cityCfg?.localKeywords ?? [
    'reservation',
    'cancellation policy',
    'last order',
    'corkage',
    'minimum spend',
    'service charge',
    'recent review',
  ];
  const taxNote = cityCfg?.taxNote ?? '請依餐廳實際帳單與當地稅制為準。';

  onProgress?.(2, '正在透過 Gemini Grounding（Google Maps + Search + 官網讀取）檢索近 3 個月情報...');

  const mapsPrompt = [
    `請透過 Google Maps Grounding 查詢這間餐廳的最新公開資訊與評論脈絡（今天日期：${today}）：`,
    `- 餐廳英文名稱：${restaurant.nameEn}`,
    `- 地區與地址：${restaurant.location} / ${restaurant.addressEn}`,
    `- 座標：${restaurant.lat}, ${restaurant.lng}`,
    livePlace ? `- 已對齊 Google Place 名稱：${livePlace.displayName}（地址：${livePlace.formattedAddress}）` : '',
    '',
    '請整理：',
    '1. 該店的當地語言正確店名與地址（若有）。',
    '2. 高頻被稱讚的 2–3 道招牌餐點（附上當地語言與英文）。',
    '3. 食客近期反覆提到的缺點或注意事項（份量、調味、熟度、排隊、服務、價格感受、是否與飯店本體混淆）。',
    '4. 評論提到的實際人均消費與付款方式。',
    '5. 若資料不足，請直接明說不足，切勿猜測。',
  ]
    .filter(Boolean)
    .join('\n');

  const searchPrompt = [
    `今天日期是 ${today}，請優先鎖定近 3 個月（${ninetyDaysAgo} 至 ${today}）的公開資訊，並針對下列餐廳進行深度查證：`,
    `- 餐廳：${restaurant.nameEn}（${restaurant.location}）`,
    livePlace?.displayName ? `- 當地名稱：${livePlace.displayName}` : '',
    `- 地址：${restaurant.addressEn}`,
    restaurant.websiteUrl ? `- 官方網站（請用 url_context 讀取確認細節）：${restaurant.websiteUrl}` : '',
    livePlace?.websiteUri && livePlace.websiteUri !== restaurant.websiteUrl
      ? `- Places 官網連結：${livePlace.websiteUri}`
      : '',
    `- 該地區重點檢索詞（請務必使用 ${localLangName} 檢索）：${localKeywords.join('、')}`,
    '',
    '請盡量讀取官方網站／訂位頁（例如 inline、CatchTable、TableCheck、SevenRooms、Chope、OpenTable、Resy、Tabling）並搜尋近 90 天新聞與食記：',
    '1. 主廚是否換人、搬遷、菜單配方調整、口味穩定度（份量、調味、熟度）。',
    '2. 招牌必點菜與近期反覆出現的地雷缺點。',
    '3. 營業時間、午休／中場休息（Break Time）、最後點餐時間（L.O.）、近期臨時公休或彈性店休公告。',
    '4. 訂位與候位機制（是否僅收線上訂位、現場候位／取號規則、遲到保留分鐘數、訂金與取消扣款規則）。',
    '5. 實際午晚餐消費區間（菜單套餐實價或近期帳單金額）。',
    '6. 隱藏門檻：每人／每桌低消、服務費（%）、開瓶費／切餅費、限時用餐分鐘數、付款方式（現金／刷卡／海外卡／行動支付）。',
    '請明確區分「官方／訂位頁明載」與「食客文章回報」，查不到請直接寫「查無公開資訊」。',
  ]
    .filter(Boolean)
    .join('\n');

  const [mapsResult, searchResult] = await Promise.allSettled([
    ai.interactions.create({
      model,
      store: false,
      input: mapsPrompt,
      tools: [
        {
          type: 'google_maps',
          latitude: restaurant.lat,
          longitude: restaurant.lng,
        },
      ],
    }),
    ai.interactions.create({
      model,
      store: false,
      input: searchPrompt,
      tools: [{ type: 'google_search' }, { type: 'url_context' }],
    }),
  ]);

  const warnings: string[] = [];
  let mapsEvidence = '（Google Maps Grounding 無回傳結果）';
  let searchEvidence = '（Google Search + URL Context 無回傳結果）';
  const collectedSources: AuditSource[] = [];

  if (restaurant.michelinUrlLocal) {
    collectedSources.push({
      title: `米其林指南官方（${localLangName}）`,
      url: restaurant.michelinUrlLocal,
      kind: 'michelin',
    });
  }
  if (livePlace?.googleMapsUri) {
    collectedSources.push({
      title: `Google Maps · ${livePlace.displayName}`,
      url: livePlace.googleMapsUri,
      kind: 'maps',
    });
  }
  if (restaurant.websiteUrl) {
    collectedSources.push({
      title: '餐廳官方網站',
      url: restaurant.websiteUrl,
      kind: 'official',
    });
  }

  if (mapsResult.status === 'fulfilled') {
    mapsEvidence = mapsResult.value.output_text || mapsEvidence;
    collectedSources.push(...extractCitationsFromInteraction(mapsResult.value));
  } else {
    warnings.push(`Google Maps Grounding 部分失敗：${formatGeminiError(mapsResult.reason)}`);
  }

  if (searchResult.status === 'fulfilled') {
    searchEvidence = searchResult.value.output_text || searchEvidence;
    collectedSources.push(...extractCitationsFromInteraction(searchResult.value));
  } else {
    warnings.push(`Google Search / 官網讀取部分失敗：${formatGeminiError(searchResult.reason)}`);
  }

  if (mapsResult.status === 'rejected' && searchResult.status === 'rejected' && !livePlace) {
    throw new Error(warnings.join('\n'));
  }

  onProgress?.(3, '正在交叉驗證證據並產出防幻覺結構化防雷報告...');

  const placesEvidenceText = livePlace
    ? JSON.stringify(
        {
          displayName: livePlace.displayName,
          formattedAddress: livePlace.formattedAddress,
          rating: livePlace.rating,
          userRatingCount: livePlace.userRatingCount,
          priceLevel: livePlace.priceLevel,
          priceRangeText: livePlace.priceRangeText,
          weekdayDescriptions: livePlace.weekdayDescriptions,
          paymentSummary: livePlace.paymentSummary,
          reservable: livePlace.reservable,
          reviewSummary: livePlace.reviewSummary,
          businessStatus: livePlace.businessStatus,
          matchConfidence: livePlace.matchConfidence,
          matchNote: livePlace.matchNote,
          reviewsSampleUpTo5: livePlace.reviews,
        },
        null,
        2
      )
    : '（未啟用或未匹配到 Google Places 即時資料）';

  const synthesisPrompt = [
    `你是一位極度嚴謹、禁止腦補幻覺的美食實測研究編輯。請**僅根據以下已查證資料**，為這間米其林餐廳產出符合 JSON Schema 的結構化「繁體中文＋雙語」防雷報告。`,
    `今天日期：${today}；近 3 個月視窗：${ninetyDaysAgo} 至 ${today}。`,
    '',
    '【嚴格防幻覺規則】',
    '1. 絕不可編造低消、開瓶費、服務費、限時用餐、最後點餐時間、取消規定或價格數字。',
    '2. 任何查證資料中未明確提到的欄位，必須誠實填入「查無公開資訊，建議向店家確認」，並將該區塊 confidence 設為 "not_found"。',
    '3. 官方網站／訂位頁明載的資訊才可設為 "verified_official"；僅來自食客評論或部落格的資訊設為 "reported_by_diners"。',
    '4. 若近 3 個月樣本極少或評論日期不明，stabilityVerdict 必須設為 "insufficient_data"，並在 windowLabel 誠實說明。',
    '5. 餐廳名稱、住址、料理種類、推薦餐點請同時提供「當地語言」與「英文」。',
    '6. 地區稅費提醒：' + taxNote,
    '',
    '【米其林權威基礎資料（來自 ngshiheng/michelin-my-maps）】',
    JSON.stringify(
      {
        nameEn: restaurant.nameEn,
        addressEn: restaurant.addressEn,
        location: restaurant.location,
        award: restaurant.award,
        greenStar: restaurant.greenStar,
        cuisinesLocal: restaurant.cuisinesLocal,
        cuisinesEn: restaurant.cuisinesEn,
        priceSymbol: restaurant.price,
        facilities: restaurant.facilities,
        cashOnly: restaurant.cashOnly,
        phone: restaurant.phone,
        websiteUrl: restaurant.websiteUrl,
        descriptionEn: restaurant.descriptionEn,
      },
      null,
      2
    ),
    '',
    '【Google Places API (New) 即時資料（最多 5 則評論樣本）】',
    placesEvidenceText,
    '',
    '【Gemini Google Maps Grounding 查證結果】',
    mapsEvidence,
    '',
    '【Gemini Google Search + 官網 url_context 查證結果】',
    searchEvidence,
  ].join('\n');

  const synthResp = await ai.interactions.create({
    model,
    store: false,
    input: synthesisPrompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: DEEP_AUDIT_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
  });

  onProgress?.(4, '整理引用來源與完成報告...');

  const jsonText = synthResp.output_text || '';
  if (!jsonText.trim()) {
    throw new Error('Gemini 結構化彙整未回傳內容，請重試。');
  }

  let parsed: Omit<DeepAuditReport, 'restaurantId' | 'sources' | 'generatedAt' | 'isSamplePreview'>;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Gemini 回傳的 JSON 格式解析失敗，請重試一次。');
  }

  // Deduplicate verified sources by URL
  const dedupSources = new Map<string, AuditSource>();
  for (const s of collectedSources) {
    const clean = sanitizeHttpUrl(s.url);
    if (clean && !dedupSources.has(clean)) {
      dedupSources.set(clean, { ...s, url: clean });
    }
  }

  return {
    restaurantId: restaurant.id,
    ...parsed,
    sources: [...dedupSources.values()],
    generatedAt: new Date().toISOString(),
    isSamplePreview: false,
    entityMatchConfidence: livePlace?.matchConfidence,
    entityMatchNote: livePlace?.matchNote,
    citySpecificTips: cityCfg?.taxNote,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
