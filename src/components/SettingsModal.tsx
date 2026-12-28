import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Languages,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ApiSettings, DatasetMeta, UserRestaurantOverride } from '../types/michelin';
import {
  clearApiSettings,
  clearAuditCache,
  exportUserDataJson,
  importUserDataJson,
  saveApiSettings,
} from '../lib/storage';
import { triggerFileDownload } from '../lib/export';
import { GITHUB_ACTIONS_SYNC_URL, UPSTREAM_REPO_URL } from '../lib/constants';
import { ZhNameMatcherPanel } from './ZhNameMatcherPanel';

interface SettingsModalProps {
  open: boolean;
  settings: ApiSettings;
  meta: DatasetMeta | null;
  overrides: Record<string, UserRestaurantOverride>;
  onClose: () => void;
  onUpdateSettings: (next: ApiSettings) => void;
  onOverridesChanged: () => Promise<void>;
  onSaveOverridesBatch: (items: UserRestaurantOverride[]) => Promise<void>;
}

type TabKey = 'keys' | 'zhnames' | 'guide' | 'data';

export function SettingsModal({
  open,
  settings,
  meta,
  overrides,
  onClose,
  onUpdateSettings,
  onOverridesChanged,
  onSaveOverridesBatch,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<TabKey>('keys');
  const [mapsKey, setMapsKey] = useState(settings.googleMapsApiKey);
  const [geminiKey, setGeminiKey] = useState(settings.geminiApiKey);
  const [geminiModel, setGeminiModel] = useState<ApiSettings['geminiModel']>(settings.geminiModel);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setMapsKey(settings.googleMapsApiKey);
      setGeminiKey(settings.geminiApiKey);
      setGeminiModel(settings.geminiModel);
      setFeedback(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, settings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const next: ApiSettings = {
      googleMapsApiKey: mapsKey.trim(),
      geminiApiKey: geminiKey.trim(),
      geminiModel,
    };
    saveApiSettings(next);
    onUpdateSettings(next);
    setFeedback('已儲存至本機瀏覽器 localStorage（絕不會上傳至 GitHub）。');
  };

  const handleClearKeys = () => {
    clearApiSettings();
    const empty: ApiSettings = {
      googleMapsApiKey: '',
      geminiApiKey: '',
      geminiModel: 'gemini-helium',
    };
    setMapsKey('');
    setGeminiKey('');
    setGeminiModel('gemini-helium');
    onUpdateSettings(empty);
    setFeedback('已清除所有本機 API Key。');
  };

  const handleExportUserJson = async () => {
    const json = await exportUserDataJson();
    triggerFileDownload(
      `michelin-my-notes-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json'
    );
    setFeedback('已匯出個人收藏、筆記與當地語補充資料。');
  };

  const handleExportPersonalPatch = () => {
    const now = new Date().toISOString();
    const entries: Record<string, Record<string, unknown>> = {};
    for (const ov of Object.values(overrides)) {
      const zh = ov.customLocalName?.trim();
      if (!zh) continue;
      entries[ov.restaurantId] = {
        zhNameOfficial: zh,
        status: 'locked_manual',
        source: 'manual',
        confidence: 100,
        evidence: 'exported_from_personal_override',
        updatedAt: now,
      };
    }
    const count = Object.keys(entries).length;
    if (count === 0) {
      setFeedback('目前沒有可匯出的個人手動補充中文店名。');
      return;
    }
    triggerFileDownload(
      `zh-name-personal-patch-${now.slice(0, 10)}.json`,
      JSON.stringify({ version: 1, updatedAt: now, entries }, null, 2),
      'application/json'
    );
    setFeedback(`已匯出 ${count} 筆個人中文店名為 Registry Patch，可用 npm run merge:zh-patch 併入 repo 永久鎖定。`);
  };

  const handleImportUserJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importUserDataJson(text);
      await onOverridesChanged();
      setFeedback(`已成功匯入 ${count} 筆個人資料。`);
    } catch (err) {
      setFeedback(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearCache = async () => {
    await clearAuditCache();
    setFeedback('已清除所有本機深度分析快取。');
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      id="settings-modal"
      className="settings-dialog"
      aria-labelledby="settings-modal-title"
      onClick={handleBackdropClick}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="settings-header">
        <h2 id="settings-modal-title">API 設定、安全教學與資料同步</h2>
        <button
          id="btn-settings-close"
          type="button"
          className="drawer-close-btn"
          aria-label="關閉設定視窗"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <div className="settings-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'keys'}
          className={`settings-tab ${tab === 'keys' ? 'settings-tab--active' : ''}`}
          onClick={() => setTab('keys')}
        >
          <KeyRound size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          API 金鑰（BYOK）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'zhnames'}
          className={`settings-tab ${tab === 'zhnames' ? 'settings-tab--active' : ''}`}
          onClick={() => setTab('zhnames')}
        >
          <Languages size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          中文店名對照
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'guide'}
          className={`settings-tab ${tab === 'guide' ? 'settings-tab--active' : ''}`}
          onClick={() => setTab('guide')}
        >
          <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          5 分鐘安全申請教學
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'data'}
          className={`settings-tab ${tab === 'data' ? 'settings-tab--active' : ''}`}
          onClick={() => setTab('data')}
        >
          <Database size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          資料備份與同步
        </button>
      </div>

      <div className="settings-body">
        {feedback && (
          <div className="alert-banner alert-banner--info" style={{ marginBottom: 4 }}>
            <CheckCircle2 size={16} />
            <span>{feedback}</span>
          </div>
        )}

        {tab === 'keys' && (
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="form-help">
              本網站為公開 GitHub Pages 靜態網頁，程式碼<strong>完全不含任何金鑰</strong>。以下金鑰僅儲存於你這台裝置的瀏覽器 <span className="guide-code">localStorage</span>，並僅直接連線官方 Google API。
            </p>

            <div className="form-group">
              <label htmlFor="input-maps-key">Google Maps / Places API (New) Key</label>
              <input
                id="input-maps-key"
                type="password"
                className="control-input"
                autoComplete="off"
                placeholder="貼上僅限 Maps JavaScript API + Places API (New) 的 Key"
                value={mapsKey}
                onChange={(e) => setMapsKey(e.target.value)}
              />
              <p className="form-help">用於顯示互動式 Google 地圖、精準實體對齊、當地語店名/住址、即時營業時間、paymentOptions 與最多 5 則樣本評論。</p>
            </div>

            <div className="form-group">
              <label htmlFor="input-gemini-key">Gemini API Key（須開通 Paid Tier）</label>
              <input
                id="input-gemini-key"
                type="password"
                className="control-input"
                autoComplete="off"
                placeholder="貼上僅限 Generative Language API 的 Key"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
              />
              <p className="form-help">用於 Gemini Interactions API 呼叫 Google Maps / Search Grounding 與官網 URL Context 讀取（Paid Tier 每月含各 5,000 次免費 Grounding 查詢）。</p>
            </div>

            <div className="form-group">
              <label htmlFor="select-gemini-model">Gemini 分析模型</label>
              <select
                id="select-gemini-model"
                className="control-select"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value as ApiSettings['geminiModel'])}
              >
                <option value="gemini-helium">gemini-helium（預設，速度快、成本最低、CP 值最高）</option>
                <option value="gemini-4-neon">gemini-4-neon（推理更深，適合複雜比較分析）</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn--primary">
                儲存設定
              </button>
              <button type="button" className="btn" onClick={handleClearKeys}>
                <Trash2 size={14} />
                清除金鑰
              </button>
            </div>
          </form>
        )}

        {tab === 'zhnames' && (
          <ZhNameMatcherPanel
            meta={meta}
            settings={settings}
            overrides={overrides}
            onSaveOverridesBatch={onSaveOverridesBatch}
            onOverridesChanged={onOverridesChanged}
          />
        )}

        {tab === 'guide' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="alert-banner alert-banner--warn" style={{ marginBottom: 0 }}>
              <ShieldCheck size={17} />
              <span>
                <strong>務必拆成兩把獨立 Key</strong>，切勿將同一把無限制 Key 同時給 Maps 與 Gemini 使用！
              </span>
            </div>
            <ol className="guide-steps">
              <li>
                <strong>建立 Maps 專用 Key</strong>：前往 Google Cloud Console → 啟用 <span className="guide-code">Maps JavaScript API</span> 與 <span className="guide-code">Places API (New)</span> → 建立 API Key，並在「API 限制」中<strong>僅勾選這兩項</strong>。
              </li>
              <li>
                <strong>建立 Gemini 專用 Key</strong>：前往 Google AI Studio 申請 Key（啟用 Paid Tier 才能呼叫 Grounding；每月各含 5,000 次免費查詢），再到 GCP Credentials 將該 Key 限制為僅允許 <span className="guide-code">Generative Language API</span>。
              </li>
              <li>
                <strong>設定 HTTP Referrer 鎖定</strong>：兩把 Key 都設定網站限制為{' '}
                <span className="guide-code">https://vicabon.github.io/*</span>（若要在自己電腦開發測試可另加 <span className="guide-code">http://localhost:*</span>）。
              </li>
              <li>
                <strong>設定每日配額上限</strong>：在 GCP「配額」將 Places API 與 Gemini API 設每日上限（例如 100–200 次），並設定低額預算警示（如 US$5）。
              </li>
              <li>
                <strong>費用與條款參考</strong>：Google Maps Platform 使用可能產生帳單費用；請妥善保管金鑰限制設定（
                <a
                  href="https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  官方金鑰限制文件
                </a>
                ）。
              </li>
            </ol>
          </div>
        )}

        {tab === 'data' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="kv-item">
              <div className="kv-item__label">上游米其林名單持續同步狀態</div>
              <div className="kv-item__val">
                來源：<a href={UPSTREAM_REPO_URL} target="_blank" rel="noopener noreferrer">ngshiheng/michelin-my-maps</a>（MIT 授權）
                {'\n'}
                上游 Commit：{meta?.upstreamCommitSha || '—'} · 全球收錄：{meta?.totalGlobal.toLocaleString() ?? '—'} 間餐廳（{meta?.totalCountries ?? '—'} 國／地區）
                {'\n'}
                本網站同步時間：{meta?.syncedAt ? meta.syncedAt.replace('T', ' ').slice(0, 19) + ' UTC' : '—'}
                {'\n'}
                自動更新頻率：每週一 03:00 UTC 由 GitHub Actions 自動抓取最新 CSV 並重新部署。
              </div>
              <div style={{ marginTop: 10 }}>
                <a
                  href={GITHUB_ACTIONS_SYNC_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--sm"
                >
                  <ExternalLink size={12} />
                  前往 GitHub Actions 手動立即同步
                </a>
              </div>
            </div>

            <div className="kv-item">
              <div className="kv-item__label">個人收藏、筆記與當地語言店名補充（IndexedDB）</div>
              <p className="form-help" style={{ marginBottom: 10 }}>
                可匯出 JSON 備份或換裝置匯入（遵守 Google Maps 條款，僅保存你的個人資料與 <span className="guide-code">placeId</span>，不會保存原始 Google 地點文字與評論）。
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn--sm" onClick={handleExportUserJson}>
                  <Download size={13} />
                  匯出我的 JSON 備份
                </button>
                <button type="button" className="btn btn--sm" onClick={handleExportPersonalPatch}>
                  <Download size={13} />
                  匯出個人中文店名為 Registry Patch
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={13} />
                  匯入 JSON 備份
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="sr-only"
                  onChange={handleImportUserJson}
                />
                <button type="button" className="btn btn--sm" onClick={handleClearCache}>
                  <Trash2 size={13} />
                  清除深度分析快取
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
