import { Globe, Info } from 'lucide-react';
import type {
  ActiveScope,
  CityMeta,
  DatasetMeta,
  TaipeiSubFilter,
} from '../types/michelin';

interface CityBarProps {
  meta: DatasetMeta;
  activeScope: ActiveScope;
  taipeiSub: TaipeiSubFilter;
  selectedCountrySlug: string;
  selectedGlobalLocation: string;
  loadingCity: boolean;
  onSelectScope: (scope: ActiveScope) => void;
  onTaipeiSubChange: (sub: TaipeiSubFilter) => void;
  onSelectGlobalCountry: (slug: string) => void;
  onSelectGlobalLocation: (location: string) => void;
}

export function CityBar({
  meta,
  activeScope,
  taipeiSub,
  selectedCountrySlug,
  selectedGlobalLocation,
  loadingCity,
  onSelectScope,
  onTaipeiSubChange,
  onSelectGlobalCountry,
  onSelectGlobalLocation,
}: CityBarProps) {
  const activeCity: CityMeta | undefined =
    activeScope !== 'global'
      ? meta.priorityCities.find((c) => c.id === activeScope)
      : undefined;

  const activeCountryMeta = meta.globalCountries.find((c) => c.slug === selectedCountrySlug);

  return (
    <section className="city-section" aria-label="地區選擇">
      <div className="city-tabs" role="tablist" aria-label="優先城市與全球探索">
        {meta.priorityCities.map((city) => {
          const isActive = activeScope === city.id;
          const displayCount =
            city.id === 'taipei' && city.subCounts
              ? city.subCounts.taipei
              : city.counts.total;
          return (
            <button
              key={city.id}
              id={`tab-city-${city.id}`}
              role="tab"
              aria-selected={isActive}
              type="button"
              className={`city-tab ${isActive ? 'city-tab--active' : ''}`}
              onClick={() => onSelectScope(city.id)}
            >
              <div className="city-tab__top">
                <span className="city-tab__name">{city.nameZh}</span>
                <span className="city-tab__count">
                  {city.id === 'taipei' && city.subCounts
                    ? `${displayCount}+${city.subCounts.newTaipei}`
                    : displayCount}
                </span>
              </div>
              <span className="city-tab__meta">
                {city.counts['3-stars'] > 0 ? `3★:${city.counts['3-stars']} ` : ''}
                {city.counts['2-stars'] > 0 ? `2★:${city.counts['2-stars']} ` : ''}
                1★:{city.counts['1-star']} · 必:{city.counts['bib-gourmand']}
                {city.counts.greenStar > 0 ? ` · 🌱${city.counts.greenStar}` : ''}
              </span>
            </button>
          );
        })}

        <button
          id="tab-city-global"
          role="tab"
          aria-selected={activeScope === 'global'}
          type="button"
          className={`city-tab ${activeScope === 'global' ? 'city-tab--active' : ''}`}
          onClick={() => onSelectScope('global')}
        >
          <div className="city-tab__top">
            <span className="city-tab__name" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Globe size={15} />
              全球探索
            </span>
            <span className="city-tab__count">{meta.totalGlobal.toLocaleString()}</span>
          </div>
          <span className="city-tab__meta">{meta.totalCountries} 國家／地區</span>
        </button>
      </div>

      {activeCity && (
        <div className="city-subbar">
          <div className="city-tip">
            <Info size={16} />
            <span>
              <strong>{activeCity.nameZh}防雷重點：</strong>
              {activeCity.diningTip}
            </span>
          </div>

          {activeCity.id === 'taipei' && activeCity.subCounts && (
            <div className="segmented" role="group" aria-label="台北市與新北市範圍切換">
              <button
                type="button"
                className={`segmented__btn ${taipeiSub === 'taipei' ? 'segmented__btn--active' : ''}`}
                onClick={() => onTaipeiSubChange('taipei')}
              >
                僅台北市 ({activeCity.subCounts.taipei})
              </button>
              <button
                type="button"
                className={`segmented__btn ${taipeiSub === 'all' ? 'segmented__btn--active' : ''}`}
                onClick={() => onTaipeiSubChange('all')}
              >
                含新北市 ({activeCity.counts.total})
              </button>
              <button
                type="button"
                className={`segmented__btn ${taipeiSub === 'new-taipei' ? 'segmented__btn--active' : ''}`}
                onClick={() => onTaipeiSubChange('new-taipei')}
              >
                僅新北市 ({activeCity.subCounts.newTaipei})
              </button>
            </div>
          )}
        </div>
      )}

      {activeScope === 'global' && (
        <div className="global-picker">
          <div className="global-picker__field">
            <label htmlFor="global-country-select">選擇國家／地區（按需載入，來源同上游資料集）</label>
            <select
              id="global-country-select"
              className="control-select"
              value={selectedCountrySlug}
              onChange={(e) => onSelectGlobalCountry(e.target.value)}
            >
              {meta.globalCountries.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.nameZh} / {c.name} ({c.count})
                </option>
              ))}
            </select>
          </div>

          <div className="global-picker__field">
            <label htmlFor="global-location-select">城市／行政區篩選（可選）</label>
            <select
              id="global-location-select"
              className="control-select"
              value={selectedGlobalLocation}
              disabled={loadingCity || !activeCountryMeta}
              onChange={(e) => onSelectGlobalLocation(e.target.value)}
            >
              <option value="">
                全部城市 ({activeCountryMeta?.count ?? 0})
              </option>
              {activeCountryMeta?.locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </section>
  );
}
