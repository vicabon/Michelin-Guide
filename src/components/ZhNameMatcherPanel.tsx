import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  FileCode2,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type {
  ApiSettings,
  AwardTier,
  DatasetMeta,
  RestaurantRecord,
  UserRestaurantOverride,
  ZhRegionCode,
} from '../types/michelin';
import { ALL_AWARD_TIERS, AWARD_META, DEFAULT_GEMINI_MODEL } from '../lib/constants';
import { triggerFileDownload } from '../lib/export';
import { exportUserDataJson, importUserDataJson } from '../lib/storage';
import {
  buildRegistryPatchFromMatches,
  buildSlugCalibrationDiff,
  parseMichelinListingHtml,
  parseOfficialChineseListText,
  runZeroTokenBipartiteMatch,
  type BipartiteMatchItem,
} from '../lib/zhMatcher';

interface ZhNameMatcherPanelProps {
  meta: DatasetMeta | null;
  settings: ApiSettings;
  overrides: Record<string, UserRestaurantOverride>;
  onSaveOverridesBatch: (items: UserRestaurantOverride[]) => Promise<void>;
  onOverridesChanged?: () => Promise<void>;
}

const REGION_META: Record<
  ZhRegionCode,
  { label: string; slug: string; listingBaseUrl: string; listingPages: number; listingHint: string }
> = {
  TW: {
    label: '台灣（7 縣市）',
    slug: 'taiwan',
    listingBaseUrl: 'https://guide.michelin.com/tw/zh_TW/selection/taiwan/restaurants',
    listingPages: 10,
    listingHint: '每頁 48 間（共 434 間），依序開第 1～10 頁按 Ctrl+A → Ctrl+C → 貼入下方即可 100% 依網址 slug 精準校對（也相容 ?q=%E5%8F%B0%E7%81%A3 頁面）。',
  },
  HK: {
    label: '香港',
    slug: 'hong-kong-sar',
    listingBaseUrl: 'https://guide.michelin.com/hk/zh_HK/selection/hong-kong/restaurants',
    listingPages: 5,
    listingHint: '每頁 48 間，依序開第 1～5 頁複製貼入即可依 slug 精準校對。',
  },
  CN: {
    label: '中國大陸（20 城）',
    slug: 'chinese-mainland',
    listingBaseUrl: 'https://guide.michelin.com/sg/zh_CN/restaurants',
    listingPages: 1,
    listingHint: '可自行在瀏覽器開啟中國大陸任一城市簡中列表頁，Ctrl+A → Ctrl+C 貼入即可依 slug 自動過濾與校對。',
  },
};

const CLOSED_SET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['matches'],
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'zhName', 'isEnglishOfficial'],
        properties: {
          id: { type: 'string' },
          zhName: { type: 'string' },
          isEnglishOfficial: { type: 'boolean' },
        },
      },
    },
  },
} as const;

export function ZhNameMatcherPanel({
  meta,
  settings,
  overrides,
  onSaveOverridesBatch,
  onOverridesChanged,
}: ZhNameMatcherPanelProps) {
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [region, setRegion] = useState<ZhRegionCode>('TW');
  const [cityFilter, setCityFilter] = useState('');
  const [awardFilter, setAwardFilter] = useState<AwardTier | ''>('');
  const [onlyUnresolved, setOnlyUnresolved] = useState(true);
  const [rawListText, setRawListText] = useState('');

  // Scheme 4: Local HTML <slug> exact calibrator session state (never sent to server or repo)
  const [accumulatedSlugs, setAccumulatedSlugs] = useState<Record<string, string>>({});
  const [pasteBoxText, setPasteBoxText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [unselectedIds, setUnselectedIds] = useState<Set<string>>(() => new Set());
  const [calibratorTab, setCalibratorTab] = useState<'new' | 'diff'>('new');
  const [calibratorMsg, setCalibratorMsg] = useState<string | null>(null);

  const [regionRecords, setRegionRecords] = useState<RestaurantRecord[]>([]);
  const [loadingRegion, setLoadingRegion] = useState(false);
  const [matching, setMatching] = useState(false);
  const [llmRunning, setLlmRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [matches, setMatches] = useState<BipartiteMatchItem[]>([]);
  const [residualRests, setResidualRests] = useState<RestaurantRecord[]>([]);
  const [residualZh, setResidualZh] = useState<string[]>([]);
  const [showAssistQueue, setShowAssistQueue] = useState(true);
  const [manualDrafts, setManualDrafts] = useState<Record<string, string>>({});
  const [assistLimit, setAssistLimit] = useState(25);

  useEffect(() => {
    let cancelled = false;
    setLoadingRegion(true);
    setErrorMsg(null);
    setCityFilter('');
    setMatches([]);
    setResidualRests([]);
    setResidualZh([]);
    setAccumulatedSlugs({});
    setUnselectedIds(new Set());
    setCalibratorMsg(null);
    setAssistLimit(25);
    (async () => {
      try {
        const resp = await fetch(
          `${import.meta.env.BASE_URL}data/global/${REGION_META[region].slug}.json`
        );
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const list = (await resp.json()) as RestaurantRecord[];
        if (!cancelled) setRegionRecords(list);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            `無法載入 ${REGION_META[region].label} 完整資料：${err instanceof Error ? err.message : String(err)}`
          );
          setRegionRecords([]);
        }
      } finally {
        if (!cancelled) setLoadingRegion(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [region]);

  const cityOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of regionRecords) {
      s.add(r.location.split(',')[0].trim());
    }
    return [...s].sort((a, b) => a.localeCompare(b, 'en'));
  }, [regionRecords]);

  const targetRestaurants = useMemo(() => {
    return regionRecords.filter((r) => {
      if (cityFilter && r.location.split(',')[0].trim() !== cityFilter) return false;
      if (awardFilter && r.award !== awardFilter) return false;
      if (onlyUnresolved && (r.nameZh || overrides[r.id]?.customLocalName)) return false;
      return true;
    });
  }, [regionRecords, cityFilter, awardFilter, onlyUnresolved, overrides]);

  const slugDiff = useMemo(() => {
    return buildSlugCalibrationDiff(regionRecords, accumulatedSlugs, overrides);
  }, [regionRecords, accumulatedSlugs, overrides]);

  const ingestHtmlPayloads = (htmlList: string[], label: string) => {
    setErrorMsg(null);
    let parsedCards = 0;
    const nextAdditions: Record<string, string> = {};
    for (const html of htmlList) {
      const cards = parseMichelinListingHtml(html);
      parsedCards += cards.length;
      for (const c of cards) {
        nextAdditions[c.slug] = c.title;
      }
    }
    const keys = Object.keys(nextAdditions);
    if (keys.length === 0) {
      return 0;
    }
    let addedCount = 0;
    setAccumulatedSlugs((prev) => {
      const merged = { ...prev };
      for (const k of keys) {
        if (!(k in merged)) addedCount++;
        merged[k] = nextAdditions[k];
      }
      return merged;
    });
    setCalibratorMsg(
      `${label}解析完成：讀取 ${parsedCards} 張卡片（新增 ${addedCount} 筆 slug，跨頁累計中）。`
    );
    return keys.length;
  };

  const handleCalibratorPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');
    if (html && html.includes('/restaurant/')) {
      e.preventDefault();
      const count = ingestHtmlPayloads([html], '剪貼簿 HTML ');
      setPasteBoxText('');
      if (count > 0) return;
    }
    if (plain && plain.trim()) {
      e.preventDefault();
      setPasteBoxText('');
      setRawListText((prev) => (prev.trim() ? `${prev.trim()}\n${plain.trim()}` : plain.trim()));
      setCalibratorMsg(
        '偵測到純文字剪貼內容（無 HTML 連結），已自動轉入下方「純文字拼音配對（Fallback）」欄位並濾除米其林卡片雜訊。'
      );
    }
  };

  const handleCalibratorFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const htmlFiles = [...fileList].filter(
      (f) => /\.html?$/i.test(f.name) || f.type === 'text/html'
    );
    if (htmlFiles.length === 0) {
      setErrorMsg('請選擇或拖曳 .html / .htm 網頁檔案。');
      return;
    }
    try {
      const contents = await Promise.all(htmlFiles.map((f) => f.text()));
      const count = ingestHtmlPayloads(contents, `上傳 ${htmlFiles.length} 個 HTML 檔`);
      if (count === 0) {
        setErrorMsg('所選 HTML 檔中未找到任何米其林餐廳連結（/restaurant/）。請確認另存的頁面為餐廳列表頁。');
      }
    } catch (err) {
      setErrorMsg(`讀取 HTML 檔失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (htmlFileInputRef.current) htmlFileInputRef.current.value = '';
    }
  };

  const toggleCalibrationSelection = (id: string) => {
    setUnselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApplySlugCalibration = async () => {
    const selectedNew = slugDiff.newResolved.filter((item) => !unselectedIds.has(item.restaurant.id));
    const selectedDiff = slugDiff.diffs.filter((item) => !unselectedIds.has(item.restaurant.id));
    const targets = [...selectedNew, ...selectedDiff];
    if (targets.length === 0) {
      setErrorMsg('目前沒有已勾選可套用的校對項目。');
      return;
    }
    const now = new Date().toISOString();
    const items: UserRestaurantOverride[] = targets.map((t) => {
      const existing = overrides[t.restaurant.id];
      return {
        restaurantId: t.restaurant.id,
        bookmarked: Boolean(existing?.bookmarked),
        note: existing?.note ?? '',
        customLocalName: t.officialName,
        customLocalAddress: existing?.customLocalAddress,
        customIsEnglishOfficial: t.isEnglishOfficial,
        placeId: existing?.placeId,
        updatedAt: now,
      };
    });
    await onSaveOverridesBatch(items);
    setCalibratorMsg(
      `已將 ${items.length} 筆官方校對結果套用至本機瀏覽器 IndexedDB（新增 ${selectedNew.length}、修正差異 ${selectedDiff.length}），僅存於本機個人使用，未上傳至公開 Repo。`
    );
  };

  const handleExportPrivateBackup = async () => {
    try {
      const json = await exportUserDataJson();
      triggerFileDownload(
        `michelin-private-calibration-${new Date().toISOString().slice(0, 10)}.json`,
        json,
        'application/json'
      );
      setCalibratorMsg('已匯出個人本機備份 JSON（含收藏、筆記與本機校對名稱），可供換裝置匯入還原。');
    } catch (err) {
      setErrorMsg(`匯出失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleImportPrivateBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importUserDataJson(text);
      if (onOverridesChanged) await onOverridesChanged();
      setCalibratorMsg(`已從個人備份 JSON 匯入 ${count} 筆本機資料至 IndexedDB。`);
    } catch (err) {
      setErrorMsg(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
    }
  };

  const handleRunZeroTokenMatch = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const zhNames = parseOfficialChineseListText(rawListText);
    if (zhNames.length === 0) {
      setErrorMsg('請先貼上公開中文餐廳名單（每行一間，或以逗號、頓號分隔）。');
      return;
    }
    if (targetRestaurants.length === 0) {
      setErrorMsg('目前篩選範圍內沒有待配對的餐廳。請調整城市／評級條件或取消「僅待補完餐廳」。');
      return;
    }

    setMatching(true);
    try {
      // Dynamically import pinyin-pro so initial app load stays lightweight
      const { pinyin } = await import('pinyin-pro');
      const result = runZeroTokenBipartiteMatch(
        targetRestaurants,
        zhNames,
        pinyin as unknown as Parameters<typeof runZeroTokenBipartiteMatch>[2],
        0.62
      );
      setMatches(result.matched);
      setResidualRests(result.unmatchedRestaurants);
      setResidualZh(result.unmatchedZhNames);
      setStatusMsg(
        `0-Token 拼音匈牙利演算法完成：命中 ${result.matched.length} 間，剩餘英文餐廳 ${result.unmatchedRestaurants.length} 間、剩餘中文名 ${result.unmatchedZhNames.length} 個。`
      );
    } catch (err) {
      setErrorMsg(`配對失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMatching(false);
    }
  };

  const handleRunClosedSetLlm = async () => {
    if (!settings.geminiApiKey.trim()) {
      setErrorMsg('尚未設定 Gemini API Key。請先切換至「API 金鑰（BYOK）」分頁填入金鑰。');
      return;
    }
    if (residualRests.length === 0 || residualZh.length === 0) return;

    setLlmRunning(true);
    setErrorMsg(null);
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: settings.geminiApiKey.trim() });
      const allowedZh = new Set(residualZh);
      const allowedIds = new Set(residualRests.map((r) => r.id));

      const prompt = [
        '請在以下「閉集清單」之間進行嚴格一對一配對（例如意譯名或官方維持英文的品牌名）。',
        '規則：',
        '1. 每個 zhName 必須「一字不差」來自提供的候選中文清單，嚴禁編造清單外名稱。',
        '2. 無把握配對者請直接略過。',
        '3. 若 zhName 本身是英文字母（如 RAW、Amber、logy），isEnglishOfficial 設為 true。',
        '',
        '待配對英文餐廳：',
        ...residualRests.map(
          (r) =>
            `- id=${r.id} | nameEn=${r.nameEn} | cuisine=${r.cuisinesEn.join(', ')} | desc=${(r.descriptionEn || '').slice(0, 140)}`
        ),
        '',
        '剩餘官方中文名單（僅能從此集合選擇）：',
        ...residualZh.map((z) => `- ${z}`),
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: settings.geminiModel || DEFAULT_GEMINI_MODEL,
        store: false,
        input: prompt,
        response_format: {
          type: 'text',
          format: {
            type: 'json_schema',
            name: 'closed_set_zh_match',
            schema: CLOSED_SET_SCHEMA,
            strict: true,
          },
        },
      });

      const intAny = interaction as unknown as {
        output_text?: string;
        outputs?: Array<{ type?: string; text?: string }>;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      };
      let text = intAny.output_text?.trim() || '';
      if (!text && Array.isArray(intAny.outputs)) {
        const last = [...intAny.outputs].reverse().find((o) => o?.type === 'text' && o.text);
        text = last?.text?.trim() || '';
      }
      if (!text && Array.isArray(intAny.steps)) {
        const lastStep = [...intAny.steps]
          .reverse()
          .find((s) => s?.type === 'model_output' && Array.isArray(s.content));
        text =
          lastStep?.content
            ?.filter((p) => p?.type === 'text' && p.text)
            .map((p) => p.text)
            .join('')
            .trim() || '';
      }

      const parsed = JSON.parse(text) as {
        matches?: Array<{ id: string; zhName: string; isEnglishOfficial: boolean }>;
      };
      const usedZh = new Set<string>();
      const added: BipartiteMatchItem[] = [];
      for (const m of parsed.matches ?? []) {
        if (!allowedIds.has(m.id) || !allowedZh.has(m.zhName) || usedZh.has(m.zhName)) continue;
        const r = residualRests.find((x) => x.id === m.id);
        if (!r) continue;
        usedZh.add(m.zhName);
        added.push({
          restaurant: r,
          zhName: m.zhName,
          score: 90,
          isEnglishOfficial: Boolean(m.isEnglishOfficial),
          source: 'bipartite_llm_closed_set',
        });
      }

      const addedIds = new Set(added.map((a) => a.restaurant.id));
      setMatches((prev) => [...prev, ...added]);
      setResidualRests((prev) => prev.filter((r) => !addedIds.has(r.id)));
      setResidualZh((prev) => prev.filter((z) => !usedZh.has(z)));
      setStatusMsg(`AI 閉集配對完成：新增 ${added.length} 筆已驗證集合成員配對（無使用 Grounding、store: false）。`);
    } catch (err) {
      setErrorMsg(`AI 閉集配對失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLlmRunning(false);
    }
  };

  const handleApplyLocal = async () => {
    if (matches.length === 0) return;
    const now = new Date().toISOString();
    const items: UserRestaurantOverride[] = matches.map((m) => {
      const existing = overrides[m.restaurant.id];
      return {
        restaurantId: m.restaurant.id,
        bookmarked: Boolean(existing?.bookmarked),
        note: existing?.note ?? '',
        customLocalName: m.zhName.trim(),
        customLocalAddress: existing?.customLocalAddress,
        placeId: existing?.placeId,
        updatedAt: now,
      };
    });
    await onSaveOverridesBatch(items);
    setStatusMsg(`已將 ${items.length} 筆中文店名套用至本機瀏覽器 IndexedDB，列表與搜尋立即生效！`);
  };

  const handleExportPatch = () => {
    if (matches.length === 0) return;
    const patch = buildRegistryPatchFromMatches(region, matches);
    triggerFileDownload(
      `zh-name-patch-${region.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(patch, null, 2),
      'application/json'
    );
    setStatusMsg(
      `已匯出 ${matches.length} 筆 Registry Patch，可於本機執行 npm run merge:zh-patch -- <檔案路徑> 併入 repo 永久鎖定。`
    );
  };

  const stats = meta?.zhNameStats;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {stats && (
        <div className="zh-stats-grid">
          {(['TW', 'HK', 'CN'] as ZhRegionCode[]).map((code) => {
            const s = stats.byRegion[code];
            const pct = s.total > 0 ? Math.round((s.resolved * 100) / s.total) : 0;
            return (
              <div key={code} className="kv-item">
                <div className="kv-item__label">{REGION_META[code].label}</div>
                <div className="kv-item__val" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
                  {s.resolved} / {s.total}（{pct}%）
                </div>
                <div className="form-help" style={{ marginTop: 2 }}>
                  待審候選：{s.needsReview} · 未解：{s.total - s.resolved - s.needsReview}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="form-help">
        將公開新聞稿或官方中文得獎名單貼入下方，透過<strong>離線拼音＋匈牙利二部圖演算法（0 Token）</strong>一對一精準鎖定剩餘中文店名；僅在需要處理「意譯名」時才選擇性呼叫 AI 閉集配對（嚴禁編造清單外名稱）。
      </p>

      <div className="zh-matcher-controls">
        <div className="form-group">
          <label htmlFor="zh-region">地區</label>
          <select
            id="zh-region"
            className="control-select"
            value={region}
            onChange={(e) => setRegion(e.target.value as ZhRegionCode)}
          >
            <option value="TW">台灣（TW）</option>
            <option value="HK">香港（HK）</option>
            <option value="CN">中國大陸（CN）</option>
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="zh-city">城市（選填）</label>
          <select
            id="zh-city"
            className="control-select"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
          >
            <option value="">全部城市</option>
            {cityOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="zh-award">評級（選填）</label>
          <select
            id="zh-award"
            className="control-select"
            value={awardFilter}
            onChange={(e) => setAwardFilter(e.target.value as AwardTier | '')}
          >
            <option value="">全部評級</option>
            {ALL_AWARD_TIERS.map((t) => (
              <option key={t} value={t}>
                {AWARD_META[t].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scheme 4: Local HTML <slug> Exact Calibrator (0 Token, Client-side only, Private IndexedDB) */}
      <div className="zh-calibrator-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
          <div>
            <div className="kv-item__label" style={{ margin: 0 }}>
              <FileCode2 size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              官網列表 HTML <code>&lt;slug&gt;</code> 精準校對（0 Token・僅存本機）
            </div>
            <div className="form-help" style={{ marginTop: 3 }}>
              {REGION_META[region].listingHint}
              <br />
              <strong>隱私與合規：</strong>零爬蟲、零後端請求、不繞過 WAF。校對結果<strong>僅寫入本機瀏覽器 IndexedDB</strong>（供個人自用），請勿將官網擷取名單提交至公開 GitHub Repo。
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn--sm"
              onClick={handleExportPrivateBackup}
              title="匯出個人本機 IndexedDB 備份（含收藏、筆記與校對名稱），可供換裝置還原"
            >
              <Download size={12} />
              個人備份 JSON
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => backupFileInputRef.current?.click()}
            >
              <Upload size={12} />
              匯入備份
            </button>
            <input
              ref={backupFileInputRef}
              type="file"
              accept="application/json"
              className="sr-only"
              onChange={handleImportPrivateBackup}
            />
          </div>
        </div>

        <div className="zh-page-chips">
          <span className="form-help" style={{ margin: 0, fontWeight: 600 }}>快速開列表頁：</span>
          {Array.from({ length: REGION_META[region].listingPages }, (_, idx) => {
            const page = idx + 1;
            const url =
              page === 1
                ? REGION_META[region].listingBaseUrl
                : `${REGION_META[region].listingBaseUrl}/page/${page}`;
            return (
              <a
                key={page}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="zh-page-chip"
              >
                <ExternalLink size={10} />
                {REGION_META[region].listingPages === 1 ? '開啟列表' : `P${page}`}
              </a>
            );
          })}
        </div>

        <div
          className={`zh-calibrator-drop ${dragActive ? 'zh-calibrator-drop--active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleCalibratorFiles(e.dataTransfer.files);
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label htmlFor="zh-html-paste" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
              <ClipboardPaste size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              在此按 Ctrl+V / ⌘+V 貼上整頁內容（自動讀取剪貼簿 HTML 連結）
            </label>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => htmlFileInputRef.current?.click()}
            >
              <Upload size={12} />
              批次上傳 .html 檔
            </button>
            <input
              ref={htmlFileInputRef}
              type="file"
              accept=".html,.htm,text/html"
              multiple
              className="sr-only"
              onChange={(e) => void handleCalibratorFiles(e.target.files)}
            />
          </div>
          <textarea
            id="zh-html-paste"
            className="control-input zh-textarea"
            style={{ minHeight: 58 }}
            placeholder="打開上方米其林列表頁 → Ctrl+A 全選 → Ctrl+C 複製 → 點這裡按 Ctrl+V 貼上。重複貼完每一頁會自動跨頁累計並依 slug 去重；也可直接拖入 Ctrl+S 另存的 .html 檔。"
            value={pasteBoxText}
            onPaste={handleCalibratorPaste}
            onChange={(e) => setPasteBoxText(e.target.value)}
          />
        </div>

        {calibratorMsg && (
          <div className="alert-banner alert-banner--info" style={{ marginBottom: 0 }}>
            <CheckCircle2 size={14} />
            <span>{calibratorMsg}</span>
          </div>
        )}

        {Object.keys(accumulatedSlugs).length > 0 && (() => {
          const matchedTotal =
            slugDiff.newResolved.length + slugDiff.diffs.length + slugDiff.unchangedCount;
          const totalInRegion = regionRecords.length || 1;
          const pct = Math.min(100, Math.round((matchedTotal * 100) / totalInRegion));
          const activeList = calibratorTab === 'new' ? slugDiff.newResolved : slugDiff.diffs;
          const selectedNewCount = slugDiff.newResolved.filter(
            (i) => !unselectedIds.has(i.restaurant.id)
          ).length;
          const selectedDiffCount = slugDiff.diffs.filter(
            (i) => !unselectedIds.has(i.restaurant.id)
          ).length;

          return (
            <>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4, flexWrap: 'wrap', gap: 6 }}>
                  <span>
                    已累計匹配：<strong>{matchedTotal} / {regionRecords.length} 間（{pct}%）</strong>
                    {' · '}新補齊 <strong>{slugDiff.newResolved.length}</strong>
                    {' · '}差異待確認 <strong>{slugDiff.diffs.length}</strong>
                    {' · '}完全一致 <strong>{slugDiff.unchangedCount}</strong>
                    {slugDiff.ignoredSlugs.length > 0 && (
                      <> · 略過非名單連結 {slugDiff.ignoredSlugs.length}</>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => {
                      setAccumulatedSlugs({});
                      setUnselectedIds(new Set());
                      setCalibratorMsg('已清空跨頁累計暫存池。');
                    }}
                  >
                    <Trash2 size={12} />
                    清空暫存
                  </button>
                </div>
                <div className="zh-progress-bar">
                  <div className="zh-progress-bar__fill" style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn--sm ${calibratorTab === 'new' ? 'btn--primary' : ''}`}
                    onClick={() => setCalibratorTab('new')}
                  >
                    新補齊（{slugDiff.newResolved.length}）
                  </button>
                  <button
                    type="button"
                    className={`btn btn--sm ${calibratorTab === 'diff' ? 'btn--primary' : ''}`}
                    onClick={() => setCalibratorTab('diff')}
                  >
                    差異校對（{slugDiff.diffs.length}）
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  disabled={selectedNewCount + selectedDiffCount === 0}
                  onClick={() => void handleApplySlugCalibration()}
                >
                  套用已勾選至本機 IndexedDB（{selectedNewCount + selectedDiffCount} 筆）
                </button>
              </div>

              {activeList.length > 0 ? (
                <div className="zh-match-table-wrap">
                  <table className="zh-match-table">
                    <thead>
                      <tr>
                        <th style={{ width: 32 }}>選</th>
                        <th>英文店名 / 城市</th>
                        <th>{calibratorTab === 'new' ? '官網正式店名' : '現有名稱 → 官網正式店名'}</th>
                        <th>類型</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeList.map((item) => {
                        const checked = !unselectedIds.has(item.restaurant.id);
                        return (
                          <tr key={item.restaurant.id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCalibrationSelection(item.restaurant.id)}
                                aria-label={`選取 ${item.restaurant.nameEn}`}
                              />
                            </td>
                            <td>
                              <div style={{ fontWeight: 600 }}>{item.restaurant.nameEn}</div>
                              <div className="form-help" style={{ margin: 0 }}>
                                {AWARD_META[item.restaurant.award].label} ·{' '}
                                {item.restaurant.location.split(',')[0].trim()}
                              </div>
                            </td>
                            <td>
                              {calibratorTab === 'diff' && (
                                <div className="zh-diff-old">
                                  {item.existingName}
                                  <span style={{ marginLeft: 4, fontSize: '0.7rem' }}>
                                    ({item.existingSource === 'override' ? '本機' : '預設'})
                                  </span>
                                </div>
                              )}
                              <div className="zh-diff-new">{item.officialName}</div>
                            </td>
                            <td style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>
                              {item.isEnglishOfficial ? '官方即外文' : '中文'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="form-help" style={{ margin: 0 }}>
                  {calibratorTab === 'new'
                    ? '目前已累計的卡片中沒有未解的新補齊項目。'
                    : '目前已累計的卡片與現有名稱完全一致，無差異！'}
                </div>
              )}
            </>
          );
        })()}
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}>
        <input
          type="checkbox"
          checked={onlyUnresolved}
          onChange={(e) => setOnlyUnresolved(e.target.checked)}
        />
        僅針對尚未補齊官方中文店名的餐廳進行配對（目前範圍待配對：{loadingRegion ? '載入中…' : `${targetRestaurants.length} 間`}）
      </label>

      <div className="form-group">
        <label htmlFor="zh-raw-list">貼上公開中文餐廳名單（每行一間，或逗號／頓號分隔）</label>
        <textarea
          id="zh-raw-list"
          className="control-input zh-textarea"
          rows={5}
          placeholder={'例如：\n劳松扁食店\n明月虾面\n珍珍海蛎煎\n大董'}
          value={rawListText}
          onChange={(e) => setRawListText(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn--primary"
          disabled={matching || loadingRegion}
          onClick={handleRunZeroTokenMatch}
        >
          {matching ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />}
          0-Token 拼音自動配對
        </button>

        {residualRests.length > 0 && residualZh.length > 0 && (
          <button
            type="button"
            className="btn"
            disabled={llmRunning || !settings.geminiApiKey.trim()}
            title={!settings.geminiApiKey.trim() ? '需先填入 BYOK Gemini API Key' : undefined}
            onClick={handleRunClosedSetLlm}
          >
            {llmRunning ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            AI 閉集配對剩餘意譯店（{residualRests.length} × {residualZh.length}）
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="alert-banner alert-banner--info" style={{ marginBottom: 0 }}>
          <CheckCircle2 size={15} />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="alert-banner alert-banner--error" style={{ marginBottom: 0 }}>
          <span>{errorMsg}</span>
        </div>
      )}

      {matches.length > 0 && (
        <div className="kv-item">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <div className="kv-item__label" style={{ margin: 0 }}>
              配對預覽（共 {matches.length} 筆，可微調或移除）
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--sm btn--primary" onClick={handleApplyLocal}>
                套用至本機瀏覽器
              </button>
              <button type="button" className="btn btn--sm" onClick={handleExportPatch}>
                <Download size={12} />
                匯出 Registry Patch JSON
              </button>
            </div>
          </div>

          <div className="zh-match-table-wrap">
            <table className="zh-match-table">
              <thead>
                <tr>
                  <th>英文店名</th>
                  <th>配對中文店名</th>
                  <th>分數</th>
                  <th>來源</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {matches.map((m, idx) => (
                  <tr key={m.restaurant.id}>
                    <td>{m.restaurant.nameEn}</td>
                    <td>
                      <input
                        type="text"
                        className="control-input"
                        style={{ padding: '4px 8px', fontSize: '0.82rem' }}
                        value={m.zhName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMatches((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, zhName: val } : item))
                          );
                        }}
                      />
                    </td>
                    <td>{m.score}%</td>
                    <td>
                      {m.source === 'bipartite_llm_closed_set'
                        ? 'AI 閉集'
                        : m.source === 'manual'
                          ? m.isEnglishOfficial
                            ? '官方即外文'
                            : '手動校正'
                          : '拼音'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--sm"
                        aria-label={`移除 ${m.restaurant.nameEn}`}
                        onClick={() => setMatches((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(residualRests.length > 0 || residualZh.length > 0) && (
        <div className="kv-item">
          <div className="kv-item__label">尚未配對的殘餘清單（可嘗試 AI 閉集配對或手動核對）</div>
          <div className="form-help" style={{ marginTop: 4 }}>
            <strong>英文待配（{residualRests.length}）：</strong>
            {residualRests.slice(0, 20).map((r) => r.nameEn).join('、')}
            {residualRests.length > 20 ? '…' : ''}
          </div>
          <div className="form-help" style={{ marginTop: 4 }}>
            <strong>中文待配（{residualZh.length}）：</strong>
            {residualZh.slice(0, 20).join('、')}
            {residualZh.length > 20 ? '…' : ''}
          </div>
        </div>
      )}

      <div className="kv-item">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: showAssistQueue ? 8 : 0,
          }}
        >
          <div>
            <div className="kv-item__label" style={{ margin: 0 }}>
              逐筆開米其林官網快速校正（零爬蟲・合法本人檢視）
            </div>
            <div className="form-help" style={{ marginTop: 2 }}>
              官方頁面受反機器人保護，不可自動化抓取；點選下方「開官網」在新分頁確認官方店名後，輸入中文或點擊「官方即外文」加入鎖定清單，再一鍵套用或匯出 Patch 永久保存。
            </div>
          </div>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setShowAssistQueue((v) => !v)}
          >
            {showAssistQueue ? '收合佇列' : `展開佇列（${targetRestaurants.length}）`}
          </button>
        </div>

        {showAssistQueue && (
          <>
            {loadingRegion ? (
              <div className="form-help">載入地區資料中…</div>
            ) : targetRestaurants.length === 0 ? (
              <div className="form-help">目前篩選範圍內已全部補齊！</div>
            ) : (
              <>
                <div className="zh-match-table-wrap">
                  <table className="zh-match-table">
                    <thead>
                      <tr>
                        <th>餐廳（評級／地區）</th>
                        <th>官網</th>
                        <th>中文店名校正</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {targetRestaurants.slice(0, assistLimit).map((r) => {
                        const queued = matches.some((m) => m.restaurant.id === r.id);
                        const draftVal = manualDrafts[r.id] ?? '';
                        const city = r.location.split(',')[0].trim();
                        return (
                          <tr key={r.id}>
                            <td>
                              <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>{r.nameEn}</div>
                              <div className="form-help" style={{ margin: 0 }}>
                                {AWARD_META[r.award].label} · {city}
                              </div>
                            </td>
                            <td>
                              {r.michelinUrlLocal ? (
                                <a
                                  href={r.michelinUrlLocal}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn--sm"
                                  style={{ whiteSpace: 'nowrap' }}
                                >
                                  <ExternalLink size={12} />
                                  開官網
                                </a>
                              ) : (
                                <span className="form-help">—</span>
                              )}
                            </td>
                            <td>
                              <input
                                type="text"
                                className="control-input"
                                style={{ padding: '4px 8px', fontSize: '0.82rem', minWidth: 140 }}
                                placeholder="輸入官方中文店名"
                                value={draftVal}
                                disabled={queued}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setManualDrafts((prev) => ({ ...prev, [r.id]: v }));
                                }}
                              />
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'nowrap' }}>
                                <button
                                  type="button"
                                  className="btn btn--sm btn--primary"
                                  disabled={queued || !draftVal.trim()}
                                  onClick={() => {
                                    const zh = draftVal.trim();
                                    if (!zh) return;
                                    setMatches((prev) => [
                                      ...prev,
                                      {
                                        restaurant: r,
                                        zhName: zh,
                                        score: 100,
                                        isEnglishOfficial: false,
                                        source: 'manual',
                                      },
                                    ]);
                                    setStatusMsg(`已加入手動校正：${r.nameEn} → ${zh}`);
                                  }}
                                >
                                  {queued ? '已加入' : '加入'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  disabled={queued}
                                  title="標記此店官方原名即為外文（不需中文翻譯）"
                                  onClick={() => {
                                    setMatches((prev) => [
                                      ...prev,
                                      {
                                        restaurant: r,
                                        zhName: r.nameEn,
                                        score: 100,
                                        isEnglishOfficial: true,
                                        source: 'manual',
                                      },
                                    ]);
                                    setStatusMsg(`已標記官方即外文：${r.nameEn}`);
                                  }}
                                >
                                  官方即外文
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {targetRestaurants.length > assistLimit && (
                  <div style={{ marginTop: 8, textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setAssistLimit((n) => n + 25)}
                    >
                      顯示更多（目前 {assistLimit} / {targetRestaurants.length}）
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
