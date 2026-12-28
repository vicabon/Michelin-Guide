import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Globe,
  Heart,
  Leaf,
  Loader2,
  MapPin,
  PencilLine,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ApiSettings,
  DeepAuditReport,
  LivePlaceMatch,
  RestaurantRecord,
  UserRestaurantOverride,
} from '../types/michelin';
import {
  AWARD_META,
  CONFIDENCE_META,
  COUNTRY_PLACES_LANG,
  FACILITY_BADGE_META,
  PRIORITY_CITY_CONFIG,
  VERDICT_META,
  ZH_SOURCE_LABELS,
} from '../lib/constants';
import {
  buildFallbackGoogleMapsUrl,
  buildInstagramSearchUrl,
  buildRecentReviewsSearchUrl,
} from '../lib/michelinUrl';
import { loadCachedAudit, saveCachedAudit } from '../lib/storage';
import { fetchLivePlaceForRestaurant } from '../services/googlePlacesService';
import { runDeepAntiTrapAudit } from '../services/geminiAuditService';
import { SAMPLE_AUDIT_BY_RESTAURANT_ID } from '../data/sampleAudits';

interface RestaurantDetailDrawerProps {
  restaurant: RestaurantRecord | null;
  override?: UserRestaurantOverride;
  settings: ApiSettings;
  onClose: () => void;
  onSaveOverride: (next: UserRestaurantOverride) => Promise<void>;
  onOpenSettings: () => void;
}

export function RestaurantDetailDrawer({
  restaurant,
  override,
  settings,
  onClose,
  onSaveOverride,
  onOpenSettings,
}: RestaurantDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [audit, setAudit] = useState<DeepAuditReport | null>(null);
  const [livePlace, setLivePlace] = useState<LivePlaceMatch | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressStep, setProgressStep] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingOverride, setEditingOverride] = useState(false);
  const [draftLocalName, setDraftLocalName] = useState('');
  const [draftLocalAddr, setDraftLocalAddr] = useState('');
  const [draftNote, setDraftNote] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (restaurant) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [restaurant]);

  useEffect(() => {
    if (!restaurant) return;
    setErrorMsg(null);
    setLivePlace(null);
    setLoading(false);
    setProgressMsg('');
    setProgressStep(0);
    setEditingOverride(false);
    setDraftLocalName(override?.customLocalName ?? '');
    setDraftLocalAddr(override?.customLocalAddress ?? '');
    setDraftNote(override?.note ?? '');

    let cancelled = false;
    (async () => {
      const cached = await loadCachedAudit(restaurant.id);
      if (cancelled) return;
      if (cached) {
        setAudit(cached);
      } else if (SAMPLE_AUDIT_BY_RESTAURANT_ID[restaurant.id]) {
        setAudit(SAMPLE_AUDIT_BY_RESTAURANT_ID[restaurant.id]);
      } else {
        setAudit(null);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id]);

  if (!restaurant) {
    return (
      <dialog
        ref={dialogRef}
        className="detail-dialog"
        aria-label="餐廳深度防雷詳情"
        onCancel={onClose}
      />
    );
  }

  const award = AWARD_META[restaurant.award];
  const hasMapsKey = Boolean(settings.googleMapsApiKey.trim());
  const hasGeminiKey = Boolean(settings.geminiApiKey.trim());
  const canRunLive = hasMapsKey || hasGeminiKey;
  const bookmarked = Boolean(override?.bookmarked);
  const cityCfg = restaurant.cityKey ? PRIORITY_CITY_CONFIG[restaurant.cityKey] : undefined;
  const languageCode =
    cityCfg?.placesLang ?? COUNTRY_PLACES_LANG[restaurant.country]?.placesLang ?? 'en';

  const displayLocalName =
    override?.customLocalName?.trim() ||
    livePlace?.displayName ||
    restaurant.nameZh ||
    (audit && !audit.isSamplePreview ? audit.bilingualIdentity.localName : '') ||
    '';

  const mapsLink =
    livePlace?.googleMapsUri ||
    buildFallbackGoogleMapsUrl(
      displayLocalName || restaurant.nameEn,
      restaurant.addressEn,
      restaurant.lat,
      restaurant.lng
    );

  const handleToggleBookmark = async () => {
    await onSaveOverride({
      restaurantId: restaurant.id,
      bookmarked: !bookmarked,
      note: override?.note ?? '',
      customLocalName: override?.customLocalName,
      customLocalAddress: override?.customLocalAddress,
      placeId: override?.placeId,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveCustomFields = async () => {
    await onSaveOverride({
      restaurantId: restaurant.id,
      bookmarked,
      note: draftNote.trim(),
      customLocalName: draftLocalName.trim() || undefined,
      customLocalAddress: draftLocalAddr.trim() || undefined,
      placeId: override?.placeId,
      updatedAt: new Date().toISOString(),
    });
    setEditingOverride(false);
  };

  const handleRunLiveAudit = async (forceRefresh = false) => {
    setErrorMsg(null);
    setLoading(true);
    setProgressStep(1);
    setProgressMsg('步驟 1/4：透過 Google Places API (New) 精準對齊餐廳實體與當地語言名稱...');

    try {
      let placeResult: LivePlaceMatch | null = null;
      if (hasMapsKey) {
        placeResult = await fetchLivePlaceForRestaurant(
          settings.googleMapsApiKey,
          restaurant,
          languageCode,
          forceRefresh ? undefined : override?.placeId
        );
        setLivePlace(placeResult);

        // Per Google Maps Platform ToS: store ONLY placeId in IndexedDB.
        if (placeResult?.placeId) {
          await onSaveOverride({
            restaurantId: restaurant.id,
            bookmarked,
            note: override?.note ?? '',
            customLocalName: override?.customLocalName,
            customLocalAddress: override?.customLocalAddress,
            placeId: placeResult.placeId,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      if (hasGeminiKey) {
        const report = await runDeepAntiTrapAudit(
          settings,
          restaurant,
          placeResult,
          (step, message) => {
            setProgressStep(step);
            setProgressMsg(`步驟 ${step}/4：${message}`);
          }
        );
        setAudit(report);
        await saveCachedAudit(report);
      } else {
        setProgressStep(4);
        setProgressMsg('已完成 Google Places 即時資料更新（填入 Gemini Key 可解鎖近 3 個月深度防雷報告）。');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const renderConfidence = (conf: DeepAuditReport['tasteAuthenticity']['confidence']) => {
    const meta = CONFIDENCE_META[conf];
    return <span className={`conf-tag conf-tag--${meta.tone}`}>{meta.label}</span>;
  };

  const handleDialogClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      id="restaurant-detail-drawer"
      className="detail-dialog"
      aria-labelledby="drawer-restaurant-title"
      onClick={handleDialogClick}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="drawer-header">
        <div className="drawer-header__row">
          <div style={{ minWidth: 0 }}>
            <div className="badge-row">
              <span className="badge" style={{ color: award.color, backgroundColor: award.bg }}>
                {award.stars.includes('⭐') ? `${award.stars} ${award.label}` : award.label}
              </span>
              {restaurant.greenStar && (
                <span className="badge badge--green-star">
                  <Leaf size={12} />
                  米其林綠星
                </span>
              )}
              {restaurant.price && <span className="badge badge--price">{restaurant.price}</span>}
              {restaurant.cashOnly && (
                <span className="badge badge--warning">僅收現金／不收信用卡</span>
              )}
            </div>
            <h2 id="drawer-restaurant-title" className="drawer-title">
              {displayLocalName && displayLocalName !== restaurant.nameEn
                ? displayLocalName
                : restaurant.nameEn}
            </h2>
            {displayLocalName && displayLocalName !== restaurant.nameEn && (
              <p className="drawer-subtitle">{restaurant.nameEn}</p>
            )}
            {!override?.customLocalName?.trim() &&
              !livePlace?.displayName &&
              restaurant.nameZh &&
              restaurant.nameZhSource && (
                <p className="drawer-zh-source">
                  中文店名來源：{ZH_SOURCE_LABELS[restaurant.nameZhSource] ?? restaurant.nameZhSource}
                  {typeof restaurant.nameZhConfidence === 'number' ? ` · 信心 ${restaurant.nameZhConfidence}%` : ''}
                </p>
              )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className={`bookmark-btn ${bookmarked ? 'bookmark-btn--active' : ''}`}
              aria-label={bookmarked ? '取消收藏' : '加入收藏'}
              aria-pressed={bookmarked}
              onClick={handleToggleBookmark}
            >
              <Heart size={16} fill={bookmarked ? 'currentColor' : 'none'} />
            </button>
            <button
              id="btn-drawer-close"
              type="button"
              className="drawer-close-btn"
              aria-label="關閉詳情抽屜"
              autoFocus
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="card-links">
          <a href={mapsLink} target="_blank" rel="noopener noreferrer" className="btn btn--sm">
            <MapPin size={13} />
            Google Maps
          </a>
          {(livePlace?.websiteUri || restaurant.websiteUrl) && (
            <a
              href={livePlace?.websiteUri || restaurant.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <Globe size={13} />
              餐廳官方網站
            </a>
          )}
          {restaurant.michelinUrlLocal && (
            <a
              href={restaurant.michelinUrlLocal}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <ExternalLink size={13} />
              米其林當地語頁
            </a>
          )}
          {restaurant.michelinUrlEn && restaurant.michelinUrlEn !== restaurant.michelinUrlLocal && (
            <a
              href={restaurant.michelinUrlEn}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
            >
              <ExternalLink size={13} />
              米其林英文頁
            </a>
          )}
          <a
            href={buildInstagramSearchUrl(restaurant)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn--sm"
          >
            搜店家 IG 確認臨時公休
          </a>
          <a
            href={buildRecentReviewsSearchUrl(restaurant)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn--sm"
          >
            搜近 3 個月評論
          </a>
        </div>
      </div>

      <div className="drawer-body">
        {/* Action bar */}
        <div className="audit-actions">
          <button
            id="btn-run-live-audit"
            type="button"
            className="btn btn--primary"
            disabled={loading || !canRunLive}
            onClick={() => handleRunLiveAudit(Boolean(audit && !audit.isSamplePreview))}
          >
            {loading ? (
              <Loader2 size={15} className="spin" />
            ) : audit && !audit.isSamplePreview ? (
              <RefreshCw size={15} />
            ) : (
              <Sparkles size={15} />
            )}
            {loading
              ? '分析中…'
              : audit && !audit.isSamplePreview
                ? '重新執行即時防雷分析'
                : '執行即時深度防雷分析（官方 API）'}
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => setEditingOverride((v) => !v)}
          >
            <PencilLine size={14} />
            補充當地語店名／筆記
          </button>

          {!canRunLive && (
            <button type="button" className="btn" onClick={onOpenSettings}>
              前往填入 API Key
            </button>
          )}
        </div>

        {!canRunLive && (
          <div className="alert-banner alert-banner--info">
            <AlertTriangle size={17} />
            <div>
              目前為<strong>免 API Key 模式</strong>。你仍可完整查看米其林基礎資料、一鍵開啟當地語官網／Google Maps／近 3 個月搜尋；若要在本頁自動彙整「近 3 個月口味穩定度、低消、開瓶費、限時、取消規範」，請點右上角「API 與設定」填入你自己的 Google Maps Key 與 Gemini Key（只存本機瀏覽器）。
            </div>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="alert-banner alert-banner--error">
            <AlertTriangle size={17} />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading && (
          <div className="progress-steps" aria-live="polite">
            <strong>正在執行官方 API 查證（第 {progressStep} / 4 步）</strong>
            <span>{progressMsg}</span>
          </div>
        )}

        {audit?.isSamplePreview && (
          <div className="alert-banner alert-banner--warn">
            <AlertTriangle size={17} />
            <div>
              <strong>示範預覽報告（非即時 API 結果）</strong>：下方 7 大板塊用於展示完整防雷版型。實際數值、訂位規則與近 3 個月評論請於填入 API Key 後按下「執行即時深度防雷分析」。
            </div>
          </div>
        )}

        {audit?.warnings && audit.warnings.length > 0 && (
          <div role="alert" className="alert-banner alert-banner--warn">
            <AlertTriangle size={17} />
            <div>
              {audit.warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          </div>
        )}

        {/* User Override Editor */}
        {editingOverride && (
          <div className="override-editor">
            <div className="form-group">
              <label htmlFor="override-local-name">當地語言店名（手動補充，存於本機 IndexedDB）</label>
              <input
                id="override-local-name"
                type="text"
                className="control-input"
                value={draftLocalName}
                onChange={(e) => setDraftLocalName(e.target.value)}
                placeholder="例如：頤宮 / 밍글스 / 龍景軒"
              />
            </div>
            <div className="form-group">
              <label htmlFor="override-local-addr">當地語言地址（手動補充）</label>
              <input
                id="override-local-addr"
                type="text"
                className="control-input"
                value={draftLocalAddr}
                onChange={(e) => setDraftLocalAddr(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="override-note">個人筆記（想吃的菜、同行人數限制、提醒事項）</label>
              <textarea
                id="override-note"
                rows={3}
                className="control-input"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn--primary btn--sm" onClick={handleSaveCustomFields}>
                儲存本機補充
              </button>
              <button type="button" className="btn btn--sm" onClick={() => setEditingOverride(false)}>
                取消
              </button>
            </div>
          </div>
        )}

        {/* Live Google Places Snapshot (in-memory only, ToS compliant) */}
        {livePlace && (
          <section className="audit-section">
            <div className="audit-section__header">
              <h3 className="audit-section__title">
                <MapPin size={16} />
                Google Places API (New) 即時配對快照
              </h3>
              <span
                className={`verdict-pill verdict-pill--${
                  livePlace.matchConfidence === 'high'
                    ? 'good'
                    : livePlace.matchConfidence === 'medium'
                      ? 'warn'
                      : 'bad'
                }`}
              >
                {livePlace.matchConfidence === 'high'
                  ? '高信心對齊'
                  : livePlace.matchConfidence === 'medium'
                    ? '中信心對齊'
                    : '低信心（請核對）'}
              </span>
            </div>
            <p className="form-help">{livePlace.matchNote}</p>
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-item__label">Google 評分／評論數</div>
                <div className="kv-item__val">
                  {livePlace.rating !== null ? `${livePlace.rating} ★` : '—'}（
                  {livePlace.userRatingCount?.toLocaleString() ?? 0} 則）
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-item__label">Places 價格區間</div>
                <div className="kv-item__val">{livePlace.priceRangeText || '未公開'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-item__label">付款選項（Places）</div>
                <div className="kv-item__val">{livePlace.paymentSummary || '未公開'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-item__label">接受訂位 / 營業狀態</div>
                <div className="kv-item__val">
                  {livePlace.reservable === true
                    ? '可訂位'
                    : livePlace.reservable === false
                      ? '標記不接受訂位'
                      : '未標記'}{' '}
                  · {livePlace.businessStatus || '—'}
                </div>
              </div>
            </div>
            {livePlace.reviewSummary && (
              <div className="kv-item">
                <div className="kv-item__label">Google 官方評論摘要</div>
                <div className="kv-item__val">{livePlace.reviewSummary}</div>
              </div>
            )}
            {livePlace.weekdayDescriptions.length > 0 && (
              <div className="kv-item">
                <div className="kv-item__label">即時營業時間（Google Maps）</div>
                <ul className="hours-list">
                  {livePlace.weekdayDescriptions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
            {livePlace.reviews.length > 0 && (
              <details>
                <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
                  查看 Google Places 回傳樣本評論（官方硬上限 {livePlace.reviews.length} / 5 則）
                </summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                  {livePlace.reviews.map((rev, idx) => (
                    <div key={idx} className="review-sample">
                      <div className="review-sample__meta">
                        <span>
                          {rev.author} · {rev.rating ?? '—'}★
                        </span>
                        <span>{rev.relativeTime || rev.publishTime.slice(0, 10)}</span>
                      </div>
                      <div>{rev.text || '（無文字評論）'}</div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </section>
        )}

        {/* 7-Section Structured Anti-Trap Audit Report */}
        {audit ? (
          <>
            {/* Section 1: Bilingual Identity & Recommended Dishes */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <Utensils size={16} />
                  1. 雙語基本檔案 &amp; 推薦餐點
                </h3>
                {audit.isSamplePreview ? renderConfidence('sample_preview') : renderConfidence('verified_official')}
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">餐廳名稱（當地語 / 英文）</div>
                  <div className="kv-item__val">
                    {audit.bilingualIdentity.localName || '—'}
                    {'\n'}
                    {audit.bilingualIdentity.englishName}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">餐飲種類（當地語 / 英文）</div>
                  <div className="kv-item__val">
                    {audit.bilingualIdentity.localCuisine}
                    {'\n'}
                    {audit.bilingualIdentity.englishCuisine}
                  </div>
                </div>
                <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
                  <div className="kv-item__label">餐廳住址（當地語 / 英文）</div>
                  <div className="kv-item__val">
                    {audit.bilingualIdentity.localAddress || '—'}
                    {'\n'}
                    {audit.bilingualIdentity.englishAddress}
                  </div>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-item__label">推薦餐點（當地語 &amp; 英文）</div>
                {audit.bilingualIdentity.recommendedDishes.length > 0 ? (
                  <ul className="compare-list">
                    {audit.bilingualIdentity.recommendedDishes.map((d, i) => (
                      <li key={i}>
                        <strong>{d.local}</strong> / {d.english}{' '}
                        <span className="badge badge--info" style={{ marginLeft: 4 }}>
                          {d.sourceTag === 'michelin_inspector' ? '米其林評審' : '近期食客'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="kv-item__val">查無明確推薦菜名（可能為季節性無菜單 Omakase）。</div>
                )}
              </div>
            </section>

            {/* Section 2: Taste Authenticity (Last 3 months) */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <CheckCircle2 size={16} />
                  2. 菜色與口味真實度（近 3 個月）
                </h3>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span
                    className={`verdict-pill verdict-pill--${VERDICT_META[audit.tasteAuthenticity.stabilityVerdict].tone}`}
                  >
                    {VERDICT_META[audit.tasteAuthenticity.stabilityVerdict].label}
                  </span>
                  {renderConfidence(audit.tasteAuthenticity.confidence)}
                </div>
              </div>
              <p className="form-help">檢索視窗：{audit.tasteAuthenticity.windowLabel}</p>
              <div className="kv-item">
                <div className="kv-item__val">{audit.tasteAuthenticity.summary}</div>
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">主廚換人／配方調整</div>
                  <div className="kv-item__val">{audit.tasteAuthenticity.chefOrRecipeChanges}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">份量穩定度</div>
                  <div className="kv-item__val">{audit.tasteAuthenticity.portionStability}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">調味與熟度</div>
                  <div className="kv-item__val">{audit.tasteAuthenticity.seasoningAndDoneness}</div>
                </div>
              </div>
            </section>

            {/* Section 3: Signatures vs Traps */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <ShieldAlert size={16} />
                  3. 招牌與地雷對照
                </h3>
                {renderConfidence(audit.signaturesVsTraps.confidence)}
              </div>
              <div className="compare-grid">
                <div className="compare-col compare-col--good">
                  <h4>✅ 2～3 道必點招牌</h4>
                  {audit.signaturesVsTraps.mustOrder.length > 0 ? (
                    <ul className="compare-list">
                      {audit.signaturesVsTraps.mustOrder.map((m, i) => (
                        <li key={i}>
                          <strong>{m.nameLocal}</strong> ({m.nameEn})：{m.why}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="form-help">暫無足夠近期菜色證據。</p>
                  )}
                </div>
                <div className="compare-col compare-col--warn">
                  <h4>⚠️ 反覆提到的缺點／地雷</h4>
                  {audit.signaturesVsTraps.recurringComplaints.length > 0 ? (
                    <ul className="compare-list">
                      {audit.signaturesVsTraps.recurringComplaints.map((c, i) => (
                        <li key={i}>
                          <strong>{c.issue}</strong>（{c.frequency === 'often' ? '高頻' : '偶發'}）：
                          {c.detail}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="form-help">目前公開資料中未見明顯重複負評。</p>
                  )}
                </div>
              </div>
            </section>

            {/* Section 4: Live Hours & Closures */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <CalendarClock size={16} />
                  4. 即時營業時間與公休日
                </h3>
                {renderConfidence(audit.liveHoursAndClosures.confidence)}
              </div>
              <div className="kv-item">
                <div className="kv-item__label">常態與近期營業時段</div>
                <ul className="hours-list">
                  {audit.liveHoursAndClosures.regularHours.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">午休／中場休息時段</div>
                  <div className="kv-item__val">{audit.liveHoursAndClosures.lunchBreak}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">最後點餐時間（L.O.）</div>
                  <div className="kv-item__val">{audit.liveHoursAndClosures.lastOrder}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">彈性店休／臨時公休風險</div>
                  <div className="kv-item__val">{audit.liveHoursAndClosures.flexibleClosureRisk}</div>
                </div>
              </div>
              <p className="form-help">核對建議：{audit.liveHoursAndClosures.quickCheckAdvice}</p>
            </section>

            {/* Section 5: Booking & Waiting */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <CalendarClock size={16} />
                  5. 訂位與候位機制
                </h3>
                {renderConfidence(audit.bookingAndWaiting.confidence)}
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">訂位方式</div>
                  <div className="kv-item__val">{audit.bookingAndWaiting.bookingMode}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">現場候位規則</div>
                  <div className="kv-item__val">{audit.bookingAndWaiting.walkInPolicy}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">座位保留時間</div>
                  <div className="kv-item__val">{audit.bookingAndWaiting.gracePeriod}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">訂金與取消規範</div>
                  <div className="kv-item__val">{audit.bookingAndWaiting.cancellationPolicy}</div>
                </div>
              </div>
              {audit.bookingAndWaiting.bookingPlatforms.length > 0 && (
                <div className="card-links">
                  {audit.bookingAndWaiting.bookingPlatforms.map((bp, i) =>
                    bp.url ? (
                      <a
                        key={i}
                        href={bp.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--sm"
                      >
                        <ExternalLink size={12} />
                        {bp.name}
                      </a>
                    ) : (
                      <span key={i} className="badge badge--info">
                        {bp.name}
                      </span>
                    )
                  )}
                </div>
              )}
            </section>

            {/* Section 6: Actual Spending */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <Wallet size={16} />
                  6. 實際消費區間
                </h3>
                {renderConfidence(audit.actualSpending.confidence)}
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">午餐實際消費區間（{audit.actualSpending.currency}）</div>
                  <div className="kv-item__val">{audit.actualSpending.lunchRange}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">晚餐實際消費區間（{audit.actualSpending.currency}）</div>
                  <div className="kv-item__val">{audit.actualSpending.dinnerRange}</div>
                </div>
                <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
                  <div className="kv-item__label">稅費／服務費換算提醒</div>
                  <div className="kv-item__val">{audit.actualSpending.taxAndServiceNote}</div>
                </div>
              </div>
              <p className="form-help">估價依據：{audit.actualSpending.evidenceBasis}</p>
            </section>

            {/* Section 7: Hidden Thresholds */}
            <section className="audit-section">
              <div className="audit-section__header">
                <h3 className="audit-section__title">
                  <CreditCard size={16} />
                  7. 隱藏門檻檢核表
                </h3>
                {renderConfidence(audit.hiddenThresholds.confidence)}
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-item__label">低消（每人／每桌）</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.minSpend}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">服務費</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.serviceCharge}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">開瓶費／切餅費</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.corkageFee}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">限時用餐</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.diningTimeLimit}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">付款方式（現金／刷卡／行動支付）</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.paymentMethods}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-item__label">其他規範（服裝／年齡等）</div>
                  <div className="kv-item__val">{audit.hiddenThresholds.otherRules}</div>
                </div>
              </div>
            </section>

            {/* Sources */}
            {audit.sources.length > 0 && (
              <section className="audit-section">
                <h3 className="audit-section__title">引用驗證來源</h3>
                <ul className="sources-list">
                  {audit.sources.map((s, i) => (
                    <li key={i}>
                      <a href={s.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={12} />
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="form-help">報告產出時間：{audit.generatedAt.slice(0, 19).replace('T', ' ')} UTC</p>
              </section>
            )}
          </>
        ) : (
          <section className="audit-section">
            <div className="audit-section__header">
              <h3 className="audit-section__title">
                <Utensils size={16} />
                米其林基礎檔案（上游權威資料）
              </h3>
              <span className="badge badge--info">ngshiheng/michelin-my-maps</span>
            </div>
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-item__label">英文店名</div>
                <div className="kv-item__val">{restaurant.nameEn}</div>
              </div>
              <div className="kv-item">
                <div className="kv-item__label">餐飲種類（當地語 / 英文）</div>
                <div className="kv-item__val">
                  {restaurant.cuisinesLocal.join('、')} / {restaurant.cuisinesEn.join(', ')}
                </div>
              </div>
              <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
                <div className="kv-item__label">英文地址</div>
                <div className="kv-item__val">{restaurant.addressEn}</div>
              </div>
              {restaurant.phone && (
                <div className="kv-item">
                  <div className="kv-item__label">電話</div>
                  <div className="kv-item__val">{restaurant.phone}</div>
                </div>
              )}
              <div className="kv-item">
                <div className="kv-item__label">米其林設施標籤</div>
                <div className="kv-item__val">
                  {restaurant.facilities.length > 0
                    ? restaurant.facilities
                        .map((f) => FACILITY_BADGE_META[f]?.label ?? f)
                        .join('、')
                    : '無特別標記'}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Michelin Inspector Original Description */}
        {restaurant.descriptionEn && (
          <section className="audit-section">
            <h3 className="audit-section__title">米其林評審員原文短評（English）</h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)', lineHeight: 1.65 }}>
              {restaurant.descriptionEn}
            </p>
          </section>
        )}
      </div>
    </dialog>
  );
}
