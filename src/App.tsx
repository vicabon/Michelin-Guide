import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type {
  ActiveScope,
  ApiSettings,
  AwardTier,
  DatasetMeta,
  FilterState,
  PriorityCityId,
  RestaurantRecord,
  TaipeiSubFilter,
  UserRestaurantOverride,
  ViewMode,
} from './types/michelin';
import { COUNTRY_PLACES_LANG, PRIORITY_CITY_CONFIG, UPSTREAM_REPO_URL } from './lib/constants';
import { collectCuisineOptions, filterAndSortRestaurants } from './lib/filter';
import {
  formatRestaurantsCsv,
  formatRestaurantsMarkdown,
  triggerFileDownload,
} from './lib/export';
import { loadAllOverrides, loadApiSettings, saveOverride } from './lib/storage';
import { SAMPLE_AUDIT_BY_RESTAURANT_ID } from './data/sampleAudits';
import { Header } from './components/Header';
import { CityBar } from './components/CityBar';
import { FilterBar } from './components/FilterBar';
import { RestaurantCard } from './components/RestaurantCard';
import { MapView } from './components/MapView';
import { RestaurantDetailDrawer } from './components/RestaurantDetailDrawer';
import { SettingsModal } from './components/SettingsModal';

const DEFAULT_FILTER: FilterState = {
  search: '',
  awards: [],
  greenStarOnly: false,
  excludeCashOnly: false,
  bookmarkedOnly: false,
  cuisine: '',
  prices: [],
  sort: 'award',
  taipeiSub: 'taipei',
};

const DATA_BASE = `${import.meta.env.BASE_URL}data`;

export function App() {
  const [meta, setMeta] = useState<DatasetMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [activeScope, setActiveScope] = useState<ActiveScope>('taipei');
  const [selectedCountrySlug, setSelectedCountrySlug] = useState('japan');
  const [selectedGlobalLocation, setSelectedGlobalLocation] = useState('');

  const [records, setRecords] = useState<RestaurantRecord[]>([]);
  const [loadingCity, setLoadingCity] = useState(true);
  const [cityError, setCityError] = useState<string | null>(null);
  const shardCacheRef = useRef<Map<string, RestaurantRecord[]>>(new Map());

  const [filter, setFilter] = useState<FilterState>(DEFAULT_FILTER);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [overrides, setOverrides] = useState<Record<string, UserRestaurantOverride>>({});
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings());
  const [selectedRestaurant, setSelectedRestaurant] = useState<RestaurantRecord | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const refreshOverrides = useCallback(async () => {
    const map = await loadAllOverrides();
    setOverrides(map);
  }, []);

  useEffect(() => {
    refreshOverrides();
  }, [refreshOverrides]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`${DATA_BASE}/meta.json`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as DatasetMeta;
        if (!cancelled) setMeta(data);
      } catch (err) {
        if (!cancelled) {
          setMetaError(`無法載入米其林資料索引（meta.json）：${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadShard = useCallback(async (cacheKey: string, relPath: string) => {
    setCityError(null);
    const cached = shardCacheRef.current.get(cacheKey);
    if (cached) {
      setRecords(cached);
      setLoadingCity(false);
      return;
    }
    setLoadingCity(true);
    try {
      const resp = await fetch(`${DATA_BASE}/${relPath}`);
      if (!resp.ok) {
        if (relPath.startsWith('global/') && resp.status === 404) {
          throw new Error('找不到該國家的分片檔案。若為本機開發環境，請先執行 npm run sync:data。');
        }
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as RestaurantRecord[];
      shardCacheRef.current.set(cacheKey, data);
      setRecords(data);
    } catch (err) {
      setCityError(`無法載入餐廳清單：${err instanceof Error ? err.message : String(err)}`);
      setRecords([]);
    } finally {
      setLoadingCity(false);
    }
  }, []);

  useEffect(() => {
    if (activeScope === 'global') {
      loadShard(`global:${selectedCountrySlug}`, `global/${selectedCountrySlug}.json`);
    } else {
      loadShard(`city:${activeScope}`, `cities/${activeScope}.json`);
    }
  }, [activeScope, selectedCountrySlug, loadShard]);

  const scopedRecords = useMemo(() => {
    if (activeScope === 'global' && selectedGlobalLocation) {
      return records.filter((r) => r.location === selectedGlobalLocation);
    }
    return records;
  }, [records, activeScope, selectedGlobalLocation]);

  const cuisineOptions = useMemo(() => collectCuisineOptions(scopedRecords), [scopedRecords]);

  const filteredRecords = useMemo(
    () =>
      filterAndSortRestaurants(scopedRecords, filter, overrides, {
        isTaipei: activeScope === 'taipei',
      }),
    [scopedRecords, filter, overrides, activeScope]
  );

  const scopeTotalCount = useMemo(() => {
    if (activeScope === 'taipei' && filter.taipeiSub !== 'all') {
      return scopedRecords.filter((r) => r.subRegion === filter.taipeiSub).length;
    }
    return scopedRecords.length;
  }, [scopedRecords, activeScope, filter.taipeiSub]);

  const hasActiveFilters = Boolean(
    filter.search.trim() ||
      filter.awards.length > 0 ||
      filter.greenStarOnly ||
      filter.excludeCashOnly ||
      filter.bookmarkedOnly ||
      filter.cuisine ||
      filter.prices.length > 0
  );

  const handleSelectScope = (scope: ActiveScope) => {
    setActiveScope(scope);
    setFilter((prev) => ({
      ...prev,
      cuisine: '',
      search: '',
      taipeiSub: scope === 'taipei' ? 'taipei' : prev.taipeiSub,
    }));
  };

  const handleToggleAward = (tier: AwardTier) => {
    setFilter((prev) => ({
      ...prev,
      awards: prev.awards.includes(tier)
        ? prev.awards.filter((t) => t !== tier)
        : [...prev.awards, tier],
    }));
  };

  const handleTogglePrice = (price: string) => {
    setFilter((prev) => ({
      ...prev,
      prices: prev.prices.includes(price)
        ? prev.prices.filter((p) => p !== price)
        : [...prev.prices, price],
    }));
  };

  const handleSaveOverride = useCallback(async (next: UserRestaurantOverride) => {
    await saveOverride(next);
    setOverrides((prev) => ({ ...prev, [next.restaurantId]: next }));
  }, []);

  const handleSaveOverridesBatch = useCallback(async (items: UserRestaurantOverride[]) => {
    for (const item of items) {
      await saveOverride(item);
    }
    setOverrides((prev) => {
      const next = { ...prev };
      for (const item of items) next[item.restaurantId] = item;
      return next;
    });
  }, []);

  const handleToggleBookmark = useCallback(
    async (restaurant: RestaurantRecord) => {
      const existing = overrides[restaurant.id];
      await handleSaveOverride({
        restaurantId: restaurant.id,
        bookmarked: !existing?.bookmarked,
        note: existing?.note ?? '',
        customLocalName: existing?.customLocalName,
        customLocalAddress: existing?.customLocalAddress,
        placeId: existing?.placeId,
        updatedAt: new Date().toISOString(),
      });
    },
    [overrides, handleSaveOverride]
  );

  const activeTitleLabel = useMemo(() => {
    if (activeScope === 'global') {
      const country = meta?.globalCountries.find((c) => c.slug === selectedCountrySlug);
      return selectedGlobalLocation || `${country?.nameZh ?? selectedCountrySlug}`;
    }
    const city = meta?.priorityCities.find((c) => c.id === activeScope);
    if (!city) return activeScope;
    if (activeScope === 'taipei') {
      return filter.taipeiSub === 'taipei'
        ? '台北市'
        : filter.taipeiSub === 'new-taipei'
          ? '新北市'
          : '台北市＋新北市';
    }
    return city.nameZh;
  }, [activeScope, meta, selectedCountrySlug, selectedGlobalLocation, filter.taipeiSub]);

  const mapCenterAndZoom = useMemo(() => {
    if (activeScope !== 'global') {
      const city = meta?.priorityCities.find((c) => c.id === (activeScope as PriorityCityId));
      if (city) return { center: city.center, zoom: city.zoom };
    }
    if (filteredRecords.length > 0) {
      return {
        center: { lat: filteredRecords[0].lat, lng: filteredRecords[0].lng },
        zoom: 11,
      };
    }
    return { center: { lat: 25.0478, lng: 121.5318 }, zoom: 12 };
  }, [activeScope, meta, filteredRecords]);

  const mapLanguageCode = useMemo(() => {
    if (activeScope !== 'global') {
      return PRIORITY_CITY_CONFIG[activeScope].placesLang;
    }
    const countryName = meta?.globalCountries.find((c) => c.slug === selectedCountrySlug)?.name ?? '';
    return COUNTRY_PLACES_LANG[countryName]?.placesLang ?? 'zh-TW';
  }, [activeScope, meta, selectedCountrySlug]);

  const handleExportCsv = () => {
    const csv = formatRestaurantsCsv(filteredRecords, overrides);
    triggerFileDownload(
      `michelin-${activeScope}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportMarkdown = () => {
    const md = formatRestaurantsMarkdown(filteredRecords, activeTitleLabel, overrides);
    triggerFileDownload(
      `michelin-${activeScope}-${new Date().toISOString().slice(0, 10)}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
  };

  return (
    <>
      <Header
        meta={meta}
        settings={settings}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="app-main">
        {metaError && (
          <div role="alert" className="alert-banner alert-banner--error">
            <AlertTriangle size={18} />
            <span>{metaError}</span>
          </div>
        )}

        {meta && (
          <CityBar
            meta={meta}
            activeScope={activeScope}
            taipeiSub={filter.taipeiSub}
            selectedCountrySlug={selectedCountrySlug}
            selectedGlobalLocation={selectedGlobalLocation}
            loadingCity={loadingCity}
            onSelectScope={handleSelectScope}
            onTaipeiSubChange={(sub: TaipeiSubFilter) =>
              setFilter((prev) => ({ ...prev, taipeiSub: sub }))
            }
            onSelectGlobalCountry={(slug) => {
              setSelectedCountrySlug(slug);
              setSelectedGlobalLocation('');
              setFilter((prev) => ({ ...prev, cuisine: '' }));
            }}
            onSelectGlobalLocation={setSelectedGlobalLocation}
          />
        )}

        <FilterBar
          filter={filter}
          viewMode={viewMode}
          cuisineOptions={cuisineOptions}
          totalCount={scopeTotalCount}
          filteredCount={filteredRecords.length}
          hasActiveFilters={hasActiveFilters}
          onChangeFilter={(patch) => setFilter((prev) => ({ ...prev, ...patch }))}
          onToggleAward={handleToggleAward}
          onTogglePrice={handleTogglePrice}
          onResetFilters={() =>
            setFilter((prev) => ({
              ...DEFAULT_FILTER,
              taipeiSub: prev.taipeiSub,
            }))
          }
          onViewModeChange={setViewMode}
          onExportCsv={handleExportCsv}
          onExportMarkdown={handleExportMarkdown}
        />

        {cityError && (
          <div role="alert" className="alert-banner alert-banner--error">
            <AlertTriangle size={18} />
            <span>{cityError}</span>
          </div>
        )}

        {loadingCity ? (
          <div className="empty-state">
            <Loader2 size={24} className="spin" />
            <p>正在載入米其林餐廳清單…</p>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: '0 0 10px', fontWeight: 600 }}>找不到符合目前篩選條件的餐廳</p>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setFilter((prev) => ({
                  ...DEFAULT_FILTER,
                  taipeiSub: prev.taipeiSub,
                }))
              }
            >
              重設篩選條件
            </button>
          </div>
        ) : viewMode === 'map' ? (
          <MapView
            restaurants={filteredRecords}
            overrides={overrides}
            googleMapsApiKey={settings.googleMapsApiKey}
            center={mapCenterAndZoom.center}
            zoom={mapCenterAndZoom.zoom}
            languageCode={mapLanguageCode}
            onOpenDetail={setSelectedRestaurant}
          />
        ) : (
          <section className="restaurant-grid" aria-label={`${activeTitleLabel}米其林餐廳清單`}>
            {filteredRecords.map((r, idx) => (
              <RestaurantCard
                key={r.id}
                restaurant={r}
                override={overrides[r.id]}
                deferred={idx >= 8}
                hasSamplePreview={Boolean(SAMPLE_AUDIT_BY_RESTAURANT_ID[r.id])}
                onToggleBookmark={handleToggleBookmark}
                onOpenDetail={setSelectedRestaurant}
              />
            ))}
          </section>
        )}
      </main>

      <footer className="site-footer">
        <span>
          基礎名錄來源：
          <a href={UPSTREAM_REPO_URL} target="_blank" rel="noopener noreferrer">
            ngshiheng/michelin-my-maps
          </a>
          （MIT 授權）· 每週透過 GitHub Actions 自動同步。
        </span>
        <span>
          本網站零內建金鑰；即時 Google Places 與 Gemini Grounding 採個人自帶金鑰（BYOK）。
        </span>
      </footer>

      <RestaurantDetailDrawer
        restaurant={selectedRestaurant}
        override={selectedRestaurant ? overrides[selectedRestaurant.id] : undefined}
        settings={settings}
        onClose={() => setSelectedRestaurant(null)}
        onSaveOverride={handleSaveOverride}
        onOpenSettings={() => {
          setSelectedRestaurant(null);
          setSettingsOpen(true);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        meta={meta}
        overrides={overrides}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={setSettings}
        onOverridesChanged={refreshOverrides}
        onSaveOverridesBatch={handleSaveOverridesBatch}
      />
    </>
  );
}

export default App;
