import { Settings, Star, RefreshCw } from 'lucide-react';
import type { ApiSettings, DatasetMeta } from '../types/michelin';
import { GITHUB_ACTIONS_SYNC_URL, UPSTREAM_REPO_URL } from '../lib/constants';

interface HeaderProps {
  meta: DatasetMeta | null;
  settings: ApiSettings;
  onOpenSettings: () => void;
}

export function Header({ meta, settings, onOpenSettings }: HeaderProps) {
  const hasMaps = Boolean(settings.googleMapsApiKey);
  const hasGemini = Boolean(settings.geminiApiKey);
  const syncDate = meta?.syncedAt ? meta.syncedAt.slice(0, 10) : '載入中…';

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <div className="brand">
          <div className="brand__mark" aria-hidden="true">
            <Star size={20} fill="currentColor" strokeWidth={1.6} />
          </div>
          <div>
            <h1 className="brand__title">米其林指南雙語探索 &amp; 防雷實測</h1>
            <p className="brand__subtitle">
              <span>
                資料同步：
                <a
                  href={UPSTREAM_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="brand__sync-link"
                >
                  ngshiheng/michelin-my-maps
                </a>
                {meta?.upstreamCommitSha ? ` (${meta.upstreamCommitSha})` : ''} · {syncDate}
              </span>
              <a
                href={GITHUB_ACTIONS_SYNC_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="brand__sync-link"
                title="前往 GitHub Actions 手動立即同步最新名單"
              >
                <RefreshCw size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                手動更新
              </a>
            </p>
          </div>
        </div>

        <div className="header-actions">
          <span
            className={`key-status ${hasMaps ? 'key-status--ok' : ''}`}
            title="Google Maps / Places API (New) 連線狀態"
          >
            <span className="key-status__dot" />
            Maps {hasMaps ? '已設定' : '未設定'}
          </span>
          <span
            className={`key-status ${hasGemini ? 'key-status--ok' : ''}`}
            title="Gemini API Grounding 連線狀態"
          >
            <span className="key-status__dot" />
            Gemini {hasGemini ? '已設定' : '未設定'}
          </span>
          <button
            id="btn-open-settings"
            type="button"
            className="btn"
            onClick={onOpenSettings}
          >
            <Settings size={15} />
            API 與設定
          </button>
        </div>
      </div>
    </header>
  );
}
