import type { RestaurantRecord, UserRestaurantOverride } from '../types/michelin';
import { AWARD_META } from './constants';
import { buildFallbackGoogleMapsUrl } from './michelinUrl';

function csvEscape(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatRestaurantsCsv(
  restaurants: RestaurantRecord[],
  overrides: Record<string, UserRestaurantOverride>
): string {
  const headers = [
    '評級',
    '綠星',
    '當地語言店名',
    '英文店名',
    '當地語言料理',
    '英文料理',
    '價位',
    '僅收現金',
    '當地語言地址(手動補充)',
    '英文地址',
    '電話',
    '餐廳官網',
    'Google Maps 連結',
    '米其林官網(當地語)',
    '米其林官網(英文)',
    '我的筆記',
  ];

  const lines = [headers.map(csvEscape).join(',')];
  for (const r of restaurants) {
    const ov = overrides[r.id];
    const localName = ov?.customLocalName?.trim() || r.nameZh || '';
    const row = [
      AWARD_META[r.award].label,
      r.greenStar ? '是' : '否',
      localName,
      r.nameEn,
      r.cuisinesLocal.join(' / '),
      r.cuisinesEn.join(' / '),
      r.price,
      r.cashOnly ? '是' : '否',
      ov?.customLocalAddress ?? '',
      r.addressEn,
      r.phone,
      r.websiteUrl,
      buildFallbackGoogleMapsUrl(localName || r.nameEn, r.addressEn, r.lat, r.lng),
      r.michelinUrlLocal,
      r.michelinUrlEn,
      ov?.note ?? '',
    ];
    lines.push(row.map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function formatRestaurantsMarkdown(
  restaurants: RestaurantRecord[],
  titleLabel: string,
  overrides: Record<string, UserRestaurantOverride>
): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const header = [
    `# 米其林指南清單｜${titleLabel}`,
    '',
    `共 ${restaurants.length} 間餐廳 · 匯出時間 ${new Date().toISOString().slice(0, 10)}`,
    '',
    '| 評級 | 綠星 | 餐廳名稱 | 料理（當地／英） | 價位 | 現金門檻 | 連結 |',
    '| :--- | :---: | :--- | :--- | :---: | :---: | :--- |',
  ];
  const body = restaurants.map((r) => {
    const ov = overrides[r.id];
    const localName = ov?.customLocalName?.trim() || r.nameZh || '';
    const displayName =
      localName && localName !== r.nameEn ? `${localName} / ${r.nameEn}` : r.nameEn;
    const mapsUrl = buildFallbackGoogleMapsUrl(
      localName || r.nameEn,
      r.addressEn,
      r.lat,
      r.lng
    );
    const links = [
      `[Maps](${mapsUrl})`,
      r.websiteUrl ? `[官網](${r.websiteUrl})` : '',
      r.michelinUrlLocal ? `[米其林](${r.michelinUrlLocal})` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return `| ${AWARD_META[r.award].stars} | ${r.greenStar ? '🌱' : ''} | ${esc(displayName)} | ${esc(`${r.cuisinesLocal.join('、')} / ${r.cuisinesEn.join(', ')}`)} | ${r.price || '—'} | ${r.cashOnly ? '僅收現金' : '—'} | ${links} |`;
  });
  return [...header, ...body].join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
