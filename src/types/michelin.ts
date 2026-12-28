export type AwardTier =
  | '3-stars'
  | '2-stars'
  | '1-star'
  | 'bib-gourmand'
  | 'selected';

export type PriorityCityId =
  | 'taipei'
  | 'kaohsiung'
  | 'seoul'
  | 'busan'
  | 'hong-kong'
  | 'singapore';

export type ActiveScope = PriorityCityId | 'global';

export interface RestaurantRecord {
  id: string;
  nameEn: string;
  addressEn: string;
  location: string;
  country: string;
  cityKey: PriorityCityId | null;
  subRegion?: 'taipei' | 'new-taipei';
  award: AwardTier;
  greenStar: boolean;
  price: '$' | '$$' | '$$$' | '$$$$' | '';
  priceRaw: string;
  cuisinesEn: string[];
  cuisinesLocal: string[];
  cuisinesZh: string[];
  lat: number;
  lng: number;
  phone: string;
  websiteUrl: string;
  michelinUrlEn: string;
  michelinUrlLocal: string;
  facilities: string[];
  cashOnly: boolean;
  descriptionEn: string;
  inspectorDishesHintEn: string;
  nameZh?: string;
  nameZhTw?: string;
  nameZhCn?: string;
  isEnglishOfficial?: boolean;
  nameZhStatus?: ZhRegistryStatus;
  nameZhSource?: string;
  nameZhConfidence?: number;
}

export interface AwardCounts {
  total: number;
  '3-stars': number;
  '2-stars': number;
  '1-star': number;
  'bib-gourmand': number;
  selected: number;
  greenStar: number;
}

export interface CityMeta {
  id: PriorityCityId;
  nameZh: string;
  nameLocal: string;
  nameEn: string;
  countryLabel: string;
  localLang: 'zhTW' | 'zhHK' | 'zhCN' | 'ko';
  placesLang: string;
  michelinPrefix: string;
  center: { lat: number; lng: number };
  zoom: number;
  diningTip: string;
  counts: AwardCounts;
  subCounts?: {
    taipei: number;
    newTaipei: number;
  };
}

export interface GlobalCountryMeta {
  slug: string;
  name: string;
  nameZh: string;
  count: number;
  locations: string[];
}

export type ZhRegionCode = 'TW' | 'HK' | 'CN';

export type ZhRegistryStatus =
  | 'locked_manual'
  | 'verified_official'
  | 'auto_high_conf'
  | 'needs_review';

export interface ZhNameStats {
  registryUpdatedAt: string;
  totalTarget: number;
  resolvedTotal: number;
  unresolvedTotal: number;
  byRegion: Record<ZhRegionCode, { total: number; resolved: number; needsReview: number }>;
}

export interface ZhRegistryEntry {
  upstreamHash: string;
  region: ZhRegionCode;
  nameEn: string;
  zhNameOfficial: string;
  zhNameTw: string;
  zhNameCn: string;
  isEnglishOfficial?: boolean;
  status: ZhRegistryStatus;
  source: string;
  confidence: number;
  evidence: string;
  updatedAt: string;
}

export interface ZhRegistryFile {
  version: number;
  updatedAt: string;
  entries: Record<string, ZhRegistryEntry>;
}

export interface DatasetMeta {
  upstreamRepo: string;
  upstreamUrl: string;
  upstreamLicense: string;
  upstreamCommitSha: string;
  upstreamCommitDate: string;
  syncedAt: string;
  totalGlobal: number;
  totalCountries: number;
  priorityCities: CityMeta[];
  globalCountries: GlobalCountryMeta[];
  zhNameStats?: ZhNameStats;
}

export type EvidenceConfidence =
  | 'verified_official'
  | 'reported_by_diners'
  | 'not_found'
  | 'sample_preview';

export interface RecommendedDishItem {
  local: string;
  english: string;
  sourceTag: 'michelin_inspector' | 'recent_diners';
}

export interface AuditSource {
  title: string;
  url: string;
  kind: 'official' | 'maps' | 'search' | 'michelin';
}

export interface DeepAuditReport {
  restaurantId: string;
  bilingualIdentity: {
    localName: string;
    englishName: string;
    localAddress: string;
    englishAddress: string;
    localCuisine: string;
    englishCuisine: string;
    recommendedDishes: RecommendedDishItem[];
  };
  tasteAuthenticity: {
    windowLabel: string;
    stabilityVerdict: 'stable' | 'mixed' | 'declining' | 'insufficient_data';
    chefOrRecipeChanges: string;
    portionStability: string;
    seasoningAndDoneness: string;
    summary: string;
    confidence: EvidenceConfidence;
  };
  signaturesVsTraps: {
    mustOrder: { nameLocal: string; nameEn: string; why: string }[];
    recurringComplaints: {
      issue: string;
      frequency: 'often' | 'occasional';
      detail: string;
    }[];
    confidence: EvidenceConfidence;
  };
  liveHoursAndClosures: {
    regularHours: string[];
    lunchBreak: string;
    lastOrder: string;
    flexibleClosureRisk: string;
    quickCheckAdvice: string;
    confidence: EvidenceConfidence;
  };
  bookingAndWaiting: {
    bookingMode: string;
    bookingPlatforms: { name: string; url?: string }[];
    walkInPolicy: string;
    gracePeriod: string;
    cancellationPolicy: string;
    confidence: EvidenceConfidence;
  };
  actualSpending: {
    currency: string;
    lunchRange: string;
    dinnerRange: string;
    taxAndServiceNote: string;
    evidenceBasis: string;
    confidence: EvidenceConfidence;
  };
  hiddenThresholds: {
    minSpend: string;
    serviceCharge: string;
    corkageFee: string;
    diningTimeLimit: string;
    paymentMethods: string;
    otherRules: string;
    confidence: EvidenceConfidence;
  };
  sources: AuditSource[];
  generatedAt: string;
  isSamplePreview: boolean;
  entityMatchConfidence?: 'high' | 'medium' | 'low';
  entityMatchNote?: string;
  citySpecificTips?: string;
  warnings?: string[];
}

export interface LivePlaceReview {
  author: string;
  rating: number | null;
  relativeTime: string;
  publishTime: string;
  text: string;
}

/**
 * Runtime-only Google Places API (New) result.
 * Strictly kept in memory — never persisted to IndexedDB/localStorage (per Google Maps Platform ToS).
 */
export interface LivePlaceMatch {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  googleMapsUri: string;
  websiteUri: string;
  nationalPhoneNumber: string;
  businessStatus: string;
  rating: number | null;
  userRatingCount: number | null;
  priceLevel: string;
  priceRangeText: string;
  weekdayDescriptions: string[];
  paymentSummary: string;
  reservable: boolean | null;
  reviewSummary: string;
  reviews: LivePlaceReview[];
  matchConfidence: 'high' | 'medium' | 'low';
  matchNote: string;
  distanceMeters: number | null;
}

/**
 * User-owned overrides & bookmarks stored safely in IndexedDB.
 * Only `placeId` (allowed indefinitely by Google Maps Platform ToS) is stored from GMP.
 */
export interface UserRestaurantOverride {
  restaurantId: string;
  bookmarked: boolean;
  note: string;
  customLocalName?: string;
  customLocalAddress?: string;
  customIsEnglishOfficial?: boolean;
  placeId?: string;
  updatedAt: string;
}

export interface ApiSettings {
  googleMapsApiKey: string;
  geminiApiKey: string;
  geminiModel: 'gemini-helium' | 'gemini-4-neon';
}

export type SortOption = 'award' | 'name-asc' | 'price-asc' | 'price-desc';
export type ViewMode = 'list' | 'map';
export type TaipeiSubFilter = 'all' | 'taipei' | 'new-taipei';

export interface FilterState {
  search: string;
  awards: AwardTier[];
  greenStarOnly: boolean;
  excludeCashOnly: boolean;
  bookmarkedOnly: boolean;
  cuisine: string;
  prices: string[];
  sort: SortOption;
  taipeiSub: TaipeiSubFilter;
}
