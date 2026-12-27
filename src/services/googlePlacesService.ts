import { setOptions, importLibrary } from '@googlemaps/js-api-loader';
import type { LivePlaceMatch, LivePlaceReview, RestaurantRecord } from '../types/michelin';
import { selectBestPlaceCandidate, type PlaceCandidateLike } from '../lib/placeMatcher';

let configuredKey = '';
let configuredLang = '';

function ensurePlacesOptions(apiKey: string, languageCode: string) {
  if (!apiKey.trim()) {
    throw new Error('尚未設定 Google Maps API Key。請先至右上角「設定」填入受限制的金鑰。');
  }
  if (configuredKey && configuredKey !== apiKey) {
    throw new Error('偵測到 Google Maps API Key 已變更，請重新整理網頁後再執行即時查詢。');
  }
  if (!configuredKey) {
    setOptions({
      key: apiKey,
      v: 'weekly',
      language: languageCode,
    });
    configuredKey = apiKey;
    configuredLang = languageCode;
  } else if (configuredLang !== languageCode) {
    // Individual Place / searchByText requests carry requestedLanguage / language.
    configuredLang = languageCode;
  }
}

function formatPriceRange(priceRange: unknown): string {
  if (!priceRange || typeof priceRange !== 'object') return '';
  const pr = priceRange as {
    startPrice?: { currencyCode?: string; units?: string | number };
    endPrice?: { currencyCode?: string; units?: string | number };
  };
  const fmt = (m?: { currencyCode?: string; units?: string | number }) => {
    if (!m || m.units === undefined || m.units === null) return '';
    return `${m.currencyCode ?? ''} ${m.units}`.trim();
  };
  const start = fmt(pr.startPrice);
  const end = fmt(pr.endPrice);
  if (start && end) return `${start} – ${end}`;
  return start || end || '';
}

function formatPaymentOptions(opts: unknown): string {
  if (!opts || typeof opts !== 'object') return '';
  const p = opts as {
    acceptsCreditCards?: boolean | null;
    acceptsDebitCards?: boolean | null;
    acceptsCashOnly?: boolean | null;
    acceptsNfc?: boolean | null;
  };
  const parts: string[] = [];
  if (p.acceptsCashOnly === true) parts.push('僅收現金');
  if (p.acceptsCreditCards === true) parts.push('接受信用卡');
  else if (p.acceptsCreditCards === false) parts.push('不收信用卡');
  if (p.acceptsDebitCards === true) parts.push('接受簽帳卡');
  if (p.acceptsNfc === true) parts.push('支援感應／NFC 付款');
  return parts.join('、');
}

function normalizePlacesError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  if (/REQUEST_DENIED|ApiNotActivated|not enabled|403/i.test(raw)) {
    return new Error(
      `Google Places 權限錯誤：請確認 GCP 已啟用「Maps JavaScript API」與「Places API (New)」，且 HTTP Referrer 允許目前網域。（原始訊息：${raw}）`
    );
  }
  if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return new Error(`Google Places 配額已達上限或頻率過快，請稍後再試。（${raw}）`);
  }
  if (/INVALID_ARGUMENT|InvalidKey|ApiTargetBlocked/i.test(raw)) {
    return new Error(`Google Maps API Key 無效或受限制阻擋，請檢查設定。（${raw}）`);
  }
  return new Error(`Google Places 查詢失敗：${raw}`);
}

export async function fetchLivePlaceForRestaurant(
  apiKey: string,
  restaurant: RestaurantRecord,
  languageCode: string,
  cachedPlaceId?: string
): Promise<LivePlaceMatch | null> {
  ensurePlacesOptions(apiKey, languageCode);

  try {
    const placesLib = (await importLibrary('places')) as google.maps.PlacesLibrary;
    const { Place } = placesLib;

    let targetPlaceId = cachedPlaceId?.trim() || '';
    let matchConfidence: 'high' | 'medium' | 'low' = 'high';
    let matchNote = '使用已快取之 Place ID 直接向 Google Places (New) 取得即時資料。';
    let distanceMeters: number | null = null;

    if (!targetPlaceId) {
      const searchResp = await Place.searchByText({
        textQuery: `${restaurant.nameEn} ${restaurant.location}`,
        fields: ['id', 'displayName', 'formattedAddress', 'location', 'primaryType', 'types'],
        locationBias: {
          center: { lat: restaurant.lat, lng: restaurant.lng },
          radius: 500,
        },
        language: languageCode,
        maxResultCount: 5,
      });

      const candidates: PlaceCandidateLike[] = (searchResp.places ?? []).map((p) => {
        const loc = p.location;
        return {
          id: p.id,
          displayName: p.displayName ?? '',
          formattedAddress: p.formattedAddress ?? '',
          location: loc ? { lat: loc.lat(), lng: loc.lng() } : null,
          primaryType: (p as unknown as { primaryType?: string | null }).primaryType ?? null,
          types: p.types ?? [],
        };
      });

      const matched = selectBestPlaceCandidate(restaurant, candidates);
      if (!matched.best) {
        return null;
      }
      targetPlaceId = matched.best.id;
      matchConfidence = matched.confidence;
      matchNote = matched.note;
      distanceMeters = matched.distanceMeters;
    }

    const place = new Place({
      id: targetPlaceId,
      requestedLanguage: languageCode,
    });

    await place.fetchFields({
      fields: [
        'id',
        'displayName',
        'formattedAddress',
        'googleMapsURI',
        'websiteURI',
        'nationalPhoneNumber',
        'regularOpeningHours',
        'rating',
        'userRatingCount',
        'priceLevel',
        'priceRange',
        'paymentOptions',
        'reservable',
        'reviews',
        'reviewSummary',
        'businessStatus',
      ],
    });

    const pAny = place as unknown as Record<string, unknown>;
    const rawReviews = Array.isArray(pAny.reviews) ? (pAny.reviews as Array<Record<string, unknown>>) : [];
    const reviews: LivePlaceReview[] = rawReviews.slice(0, 5).map((rev) => {
      const attr = rev.authorAttribution as { displayName?: string } | undefined;
      const pubTime = rev.publishTime instanceof Date
        ? rev.publishTime.toISOString()
        : typeof rev.publishTime === 'string'
          ? rev.publishTime
          : '';
      return {
        author: attr?.displayName ?? '匿名食客',
        rating: typeof rev.rating === 'number' ? rev.rating : null,
        relativeTime:
          typeof rev.relativePublishTimeDescription === 'string'
            ? rev.relativePublishTimeDescription
            : '',
        publishTime: pubTime,
        text: typeof rev.text === 'string' ? rev.text : '',
      };
    });

    const reviewSummaryObj = pAny.reviewSummary as { text?: string } | undefined;
    const regularHoursObj = pAny.regularOpeningHours as { weekdayDescriptions?: string[] } | undefined;

    return {
      placeId: place.id,
      displayName: place.displayName ?? restaurant.nameEn,
      formattedAddress: place.formattedAddress ?? restaurant.addressEn,
      googleMapsUri: typeof pAny.googleMapsURI === 'string' ? pAny.googleMapsURI : '',
      websiteUri: typeof pAny.websiteURI === 'string' ? pAny.websiteURI : restaurant.websiteUrl,
      nationalPhoneNumber:
        typeof pAny.nationalPhoneNumber === 'string' ? pAny.nationalPhoneNumber : restaurant.phone,
      businessStatus: typeof pAny.businessStatus === 'string' ? pAny.businessStatus : '',
      rating: typeof pAny.rating === 'number' ? pAny.rating : null,
      userRatingCount: typeof pAny.userRatingCount === 'number' ? pAny.userRatingCount : null,
      priceLevel: typeof pAny.priceLevel === 'string' ? pAny.priceLevel : '',
      priceRangeText: formatPriceRange(pAny.priceRange),
      weekdayDescriptions: Array.isArray(regularHoursObj?.weekdayDescriptions)
        ? regularHoursObj.weekdayDescriptions
        : [],
      paymentSummary: formatPaymentOptions(pAny.paymentOptions),
      reservable: typeof pAny.reservable === 'boolean' ? pAny.reservable : null,
      reviewSummary: typeof reviewSummaryObj?.text === 'string' ? reviewSummaryObj.text : '',
      reviews,
      matchConfidence,
      matchNote,
      distanceMeters,
    };
  } catch (err) {
    throw normalizePlacesError(err);
  }
}
