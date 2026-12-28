import {
  ChevronRight,
  ExternalLink,
  Globe,
  Heart,
  Leaf,
  MapPin,
  Sparkles,
} from 'lucide-react';
import type { RestaurantRecord, UserRestaurantOverride } from '../types/michelin';
import { AWARD_META, FACILITY_BADGE_META } from '../lib/constants';
import { buildFallbackGoogleMapsUrl } from '../lib/michelinUrl';

interface RestaurantCardProps {
  restaurant: RestaurantRecord;
  override?: UserRestaurantOverride;
  deferred?: boolean;
  hasSamplePreview?: boolean;
  onToggleBookmark: (restaurant: RestaurantRecord) => void;
  onOpenDetail: (restaurant: RestaurantRecord) => void;
}

export function RestaurantCard({
  restaurant,
  override,
  deferred = false,
  hasSamplePreview = false,
  onToggleBookmark,
  onOpenDetail,
}: RestaurantCardProps) {
  const award = AWARD_META[restaurant.award];
  const bookmarked = Boolean(override?.bookmarked);
  const localName = override?.customLocalName?.trim() || restaurant.nameZh || '';
  const localAddress = override?.customLocalAddress?.trim() || '';
  const googleMapsUrl = buildFallbackGoogleMapsUrl(
    localName || restaurant.nameEn,
    restaurant.addressEn,
    restaurant.lat,
    restaurant.lng
  );

  // Show high-priority threshold badges first, cap visual clutter
  const sortedFacilities = [...restaurant.facilities]
    .map((key) => ({ key, meta: FACILITY_BADGE_META[key] }))
    .filter((f): f is { key: string; meta: { label: string; severity: 'warning' | 'info' | 'perk' } } => Boolean(f.meta))
    .sort((a, b) => {
      const rank = { warning: 0, info: 1, perk: 2 };
      return rank[a.meta.severity] - rank[b.meta.severity];
    })
    .slice(0, 4);

  const localCuisineText = restaurant.cuisinesLocal.join('、');
  const enCuisineText = restaurant.cuisinesEn.join(', ');

  return (
    <article
      className={`restaurant-card ${deferred ? 'restaurant-card--deferred' : ''}`}
      data-restaurant-id={restaurant.id}
    >
      <div className="card-top">
        <div className="badge-row">
          <span
            className="badge"
            style={{ color: award.color, backgroundColor: award.bg }}
          >
            {award.stars.includes('⭐') ? `${award.stars} ${award.label}` : award.label}
          </span>
          {restaurant.greenStar && (
            <span className="badge badge--green-star">
              <Leaf size={12} />
              米其林綠星
            </span>
          )}
          {restaurant.price && (
            <span className="badge badge--price">{restaurant.price}</span>
          )}
          {hasSamplePreview && (
            <span className="badge badge--sample">含示範預覽</span>
          )}
        </div>

        <button
          type="button"
          className={`bookmark-btn ${bookmarked ? 'bookmark-btn--active' : ''}`}
          aria-label={bookmarked ? `取消收藏 ${restaurant.nameEn}` : `收藏 ${restaurant.nameEn}`}
          aria-pressed={bookmarked}
          onClick={() => onToggleBookmark(restaurant)}
        >
          <Heart size={16} fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
      </div>

      <div className="card-title-group">
        {(() => {
          const overrideName = override?.customLocalName?.trim();
          const effectiveIsEnglishOfficial = overrideName
            ? Boolean(override?.customIsEnglishOfficial)
            : Boolean(restaurant.isEnglishOfficial);
          if (localName && !effectiveIsEnglishOfficial) {
            return (
              <>
                <h2 className="card-title-local">{localName}</h2>
                <p className="card-title-en">{restaurant.nameEn}</p>
              </>
            );
          }
          return (
            <h2 className="card-title-local">
              {overrideName || restaurant.nameEn}
              {effectiveIsEnglishOfficial && (
                <span
                  className="badge"
                  style={{
                    marginLeft: 8,
                    fontSize: '0.68rem',
                    fontWeight: 500,
                    verticalAlign: 'middle',
                    color: 'var(--text-secondary, #555)',
                    backgroundColor: 'var(--surface-muted, #f1f3f5)',
                  }}
                >
                  官方即外文
                </span>
              )}
            </h2>
          );
        })()}
      </div>

      <div className="card-cuisine">
        <span>{localCuisineText}</span>
        {localCuisineText !== enCuisineText && (
          <>
            <span className="card-cuisine__sep" aria-hidden="true">|</span>
            <span>{enCuisineText}</span>
          </>
        )}
      </div>

      <div className="card-address">
        <MapPin size={14} aria-hidden="true" />
        <div>
          {localAddress && <div>{localAddress}</div>}
          <div>{restaurant.addressEn}</div>
        </div>
      </div>

      {sortedFacilities.length > 0 && (
        <div className="badge-row">
          {sortedFacilities.map(({ key, meta }) => (
            <span key={key} className={`badge badge--${meta.severity}`}>
              {meta.label}
            </span>
          ))}
        </div>
      )}

      {restaurant.inspectorDishesHintEn && (
        <p className="card-hint" title="米其林評審英文短評摘錄">
          {restaurant.inspectorDishesHintEn}
        </p>
      )}

      <div className="card-footer">
        <div className="card-links">
          {restaurant.websiteUrl && (
            <a
              href={restaurant.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <Globe size={12} />
              官網
            </a>
          )}
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn--sm"
          >
            <MapPin size={12} />
            Google Maps
          </a>
          {restaurant.michelinUrlLocal && (
            <a
              href={restaurant.michelinUrlLocal}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <ExternalLink size={12} />
              米其林當地語
            </a>
          )}
          {restaurant.michelinUrlEn && restaurant.michelinUrlEn !== restaurant.michelinUrlLocal && (
            <a
              href={restaurant.michelinUrlEn}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <ExternalLink size={12} />
              EN
            </a>
          )}
        </div>

        <button
          type="button"
          className="btn btn--primary card-audit-cta"
          onClick={() => onOpenDetail(restaurant)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={14} />
            深度防雷剖析 &amp; 詳情
          </span>
          <ChevronRight size={15} />
        </button>
      </div>
    </article>
  );
}
