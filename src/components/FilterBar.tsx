import {
  Search,
  List,
  Map as MapIcon,
  Download,
  Heart,
  Leaf,
  CreditCard,
  RotateCcw,
} from 'lucide-react';
import type { AwardTier, FilterState, SortOption, ViewMode } from '../types/michelin';
import { ALL_AWARD_TIERS, AWARD_META } from '../lib/constants';

interface FilterBarProps {
  filter: FilterState;
  viewMode: ViewMode;
  cuisineOptions: { en: string; local: string; zh: string; count: number }[];
  totalCount: number;
  filteredCount: number;
  hasActiveFilters: boolean;
  onChangeFilter: (patch: Partial<FilterState>) => void;
  onToggleAward: (tier: AwardTier) => void;
  onTogglePrice: (price: string) => void;
  onResetFilters: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onExportCsv: () => void;
  onExportMarkdown: () => void;
}

export function FilterBar({
  filter,
  viewMode,
  cuisineOptions,
  totalCount,
  filteredCount,
  hasActiveFilters,
  onChangeFilter,
  onToggleAward,
  onTogglePrice,
  onResetFilters,
  onViewModeChange,
  onExportCsv,
  onExportMarkdown,
}: FilterBarProps) {
  return (
    <section aria-label="篩選與檢視控制">
      <div className="filter-panel">
        <div className="filter-row">
          <div className="search-box">
            <Search size={16} className="search-box__icon" aria-hidden="true" />
            <input
              id="search-restaurants"
              type="search"
              className="search-box__input"
              placeholder="搜尋店名（英／當地語補充）、地址、料理種類、評審短評或我的筆記…"
              value={filter.search}
              onChange={(e) => onChangeFilter({ search: e.target.value })}
            />
          </div>

          <select
            id="filter-cuisine"
            aria-label="料理種類篩選"
            className="control-select control-select--compact"
            value={filter.cuisine}
            onChange={(e) => onChangeFilter({ cuisine: e.target.value })}
          >
            <option value="">全部料理種類</option>
            {cuisineOptions.map((c) => (
              <option key={c.en} value={c.en}>
                {c.zh} / {c.en} ({c.count})
              </option>
            ))}
          </select>

          <select
            id="filter-sort"
            aria-label="排序方式"
            className="control-select control-select--compact"
            value={filter.sort}
            onChange={(e) => onChangeFilter({ sort: e.target.value as SortOption })}
          >
            <option value="award">排序：評級優先</option>
            <option value="name-asc">排序：店名 A → Z</option>
            <option value="price-asc">排序：價位低 → 高</option>
            <option value="price-desc">排序：價位高 → 低</option>
          </select>
        </div>

        <div className="filter-row">
          <div className="pill-group" role="group" aria-label="米其林評級篩選">
            {ALL_AWARD_TIERS.map((tier) => {
              const meta = AWARD_META[tier];
              const active = filter.awards.includes(tier);
              return (
                <button
                  key={tier}
                  id={`filter-award-${tier}`}
                  type="button"
                  aria-pressed={active}
                  className={`filter-pill ${active ? 'filter-pill--active' : ''}`}
                  onClick={() => onToggleAward(tier)}
                >
                  {meta.stars !== meta.shortLabel ? (
                    <>
                      <span>{meta.stars}</span>
                      <span>{meta.shortLabel}</span>
                    </>
                  ) : (
                    <span>{meta.label}</span>
                  )}
                </button>
              );
            })}

            <button
              id="filter-green-star"
              type="button"
              aria-pressed={filter.greenStarOnly}
              className={`filter-pill filter-pill--green ${filter.greenStarOnly ? 'filter-pill--active' : ''}`}
              onClick={() => onChangeFilter({ greenStarOnly: !filter.greenStarOnly })}
            >
              <Leaf size={13} />
              米其林綠星
            </button>
          </div>

          <div className="pill-group" style={{ marginLeft: 'auto' }}>
            {(['$', '$$', '$$$', '$$$$'] as const).map((p) => {
              const active = filter.prices.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  className={`filter-pill ${active ? 'filter-pill--active' : ''}`}
                  onClick={() => onTogglePrice(p)}
                >
                  {p}
                </button>
              );
            })}

            <button
              id="filter-no-cash-only"
              type="button"
              aria-pressed={filter.excludeCashOnly}
              className={`filter-pill filter-pill--amber ${filter.excludeCashOnly ? 'filter-pill--active' : ''}`}
              onClick={() => onChangeFilter({ excludeCashOnly: !filter.excludeCashOnly })}
              title="排除米其林標籤註記為「僅收現金／不收信用卡」的餐廳"
            >
              <CreditCard size={13} />
              排除僅收現金
            </button>

            <button
              id="filter-bookmarked"
              type="button"
              aria-pressed={filter.bookmarkedOnly}
              className={`filter-pill ${filter.bookmarkedOnly ? 'filter-pill--active' : ''}`}
              onClick={() => onChangeFilter({ bookmarkedOnly: !filter.bookmarkedOnly })}
            >
              <Heart size={13} fill={filter.bookmarkedOnly ? 'currentColor' : 'none'} />
              我的收藏
            </button>

            {hasActiveFilters && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={onResetFilters}>
                <RotateCcw size={13} />
                重設
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="filter-summary-row">
        <div className="result-count" aria-live="polite">
          顯示 <strong>{filteredCount.toLocaleString()}</strong> / {totalCount.toLocaleString()} 間餐廳
          {filter.greenStarOnly ? '（已套用綠星篩選，可與星等疊加）' : ''}
        </div>

        <div className="pill-group">
          <button type="button" className="btn btn--sm" onClick={onExportCsv}>
            <Download size={13} />
            匯出 CSV
          </button>
          <button type="button" className="btn btn--sm" onClick={onExportMarkdown}>
            <Download size={13} />
            匯出 MD
          </button>
          <div className="segmented" role="group" aria-label="檢視模式切換">
            <button
              id="btn-view-list"
              type="button"
              aria-pressed={viewMode === 'list'}
              className={`segmented__btn ${viewMode === 'list' ? 'segmented__btn--active' : ''}`}
              onClick={() => onViewModeChange('list')}
            >
              <List size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              清單
            </button>
            <button
              id="btn-view-map"
              type="button"
              aria-pressed={viewMode === 'map'}
              className={`segmented__btn ${viewMode === 'map' ? 'segmented__btn--active' : ''}`}
              onClick={() => onViewModeChange('map')}
            >
              <MapIcon size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              地圖
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
