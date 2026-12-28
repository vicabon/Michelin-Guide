import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMapView,
  AdvancedMarker,
  Pin,
  InfoWindow,
} from '@vis.gl/react-google-maps';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Sparkles } from 'lucide-react';
import type { AwardTier, RestaurantRecord, UserRestaurantOverride } from '../types/michelin';
import { AWARD_META } from '../lib/constants';
import { buildFallbackGoogleMapsUrl } from '../lib/michelinUrl';

interface MapViewProps {
  restaurants: RestaurantRecord[];
  overrides: Record<string, UserRestaurantOverride>;
  googleMapsApiKey: string;
  center: { lat: number; lng: number };
  zoom: number;
  languageCode: string;
  onOpenDetail: (restaurant: RestaurantRecord) => void;
}

const PIN_COLOR: Record<AwardTier, { bg: string; border: string; glyph: string }> = {
  '3-stars': { bg: '#7A0E19', border: '#4A080F', glyph: '3' },
  '2-stars': { bg: '#B71C2B', border: '#7A0E19', glyph: '2' },
  '1-star': { bg: '#D64550', border: '#8E1622', glyph: '1' },
  'bib-gourmand': { bg: '#D97706', border: '#92400E', glyph: 'B' },
  selected: { bg: '#57524C', border: '#292524', glyph: '•' },
};

function LeafletMichelinMap({
  restaurants,
  overrides,
  center,
  zoom,
  onOpenDetail,
}: Omit<MapViewProps, 'googleMapsApiKey' | 'languageCode'>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds: [number, number][] = [];

    for (const r of restaurants.slice(0, 600)) {
      const style = PIN_COLOR[r.award];
      const ov = overrides[r.id];
      const localName = ov?.customLocalName?.trim() || r.nameZh || '';
      const title = localName && localName !== r.nameEn ? `${localName} / ${r.nameEn}` : r.nameEn;

      const marker = L.circleMarker([r.lat, r.lng], {
        radius: r.award === '3-stars' ? 10 : r.award === '2-stars' ? 9 : r.greenStar ? 8.5 : 7,
        fillColor: style.bg,
        color: r.greenStar ? '#1E6B45' : '#FFFFFF',
        weight: r.greenStar ? 3 : 1.5,
        fillOpacity: 0.92,
      });

      const popupDiv = document.createElement('div');
      popupDiv.style.minWidth = '190px';
      popupDiv.style.fontFamily = 'inherit';

      const strong = document.createElement('div');
      strong.style.fontWeight = '700';
      strong.style.fontSize = '14px';
      strong.textContent = title;

      const metaDiv = document.createElement('div');
      metaDiv.style.fontSize = '12px';
      metaDiv.style.color = '#57524C';
      metaDiv.style.margin = '4px 0 8px';
      metaDiv.textContent = `${AWARD_META[r.award].stars}${r.greenStar ? ' 🌱綠星' : ''} · ${r.cuisinesLocal.join('、')}`;

      const btnRow = document.createElement('div');
      btnRow.style.display = 'flex';
      btnRow.style.gap = '6px';
      btnRow.style.flexWrap = 'wrap';

      const auditBtn = document.createElement('button');
      auditBtn.type = 'button';
      auditBtn.textContent = '開啟防雷詳情';
      auditBtn.style.cssText =
        'background:#B71C2B;color:#fff;border:0;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;';
      auditBtn.addEventListener('click', () => onOpenDetail(r));

      const gmapsLink = document.createElement('a');
      gmapsLink.href = buildFallbackGoogleMapsUrl(
        localName || r.nameEn,
        r.addressEn,
        r.lat,
        r.lng
      );
      gmapsLink.target = '_blank';
      gmapsLink.rel = 'noopener noreferrer';
      gmapsLink.textContent = 'Google Maps';
      gmapsLink.style.cssText =
        'background:#F2EDE4;color:#1B1917;border:1px solid #D4CAB9;border-radius:6px;padding:4px 9px;font-size:12px;text-decoration:none;';

      btnRow.append(auditBtn, gmapsLink);
      popupDiv.append(strong, metaDiv, btnRow);

      marker.bindPopup(popupDiv);
      marker.addTo(layer);
      bounds.push([r.lat, r.lng]);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else {
      map.setView([center.lat, center.lng], zoom);
    }
  }, [restaurants, overrides, center.lat, center.lng, zoom, onOpenDetail]);

  return <div ref={containerRef} className="map-canvas" aria-label="米其林餐廳互動地圖（Leaflet）" />;
}

function GoogleInteractiveMap({
  restaurants,
  overrides,
  googleMapsApiKey,
  center,
  zoom,
  languageCode,
  onOpenDetail,
}: MapViewProps) {
  const [selected, setSelected] = useState<RestaurantRecord | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const win = window as unknown as { gm_authFailure?: () => void };
    const prev = win.gm_authFailure;
    win.gm_authFailure = () => {
      setAuthError(
        'Google Maps 金鑰驗證失敗（gm_authFailure）。請確認已啟用 Maps JavaScript API 且 HTTP Referrer 包含目前網域。'
      );
    };
    return () => {
      win.gm_authFailure = prev;
    };
  }, []);

  if (authError) {
    return (
      <div role="alert" className="alert-banner alert-banner--error" style={{ margin: 16 }}>
        <AlertTriangle size={18} />
        <span>{authError}</span>
      </div>
    );
  }

  return (
    <APIProvider apiKey={googleMapsApiKey} language={languageCode}>
      <div className="map-canvas">
        <GoogleMapView
          key={`${center.lat}-${center.lng}-${zoom}`}
          defaultCenter={center}
          defaultZoom={zoom}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="greedy"
          style={{ width: '100%', height: '100%' }}
        >
          {restaurants.slice(0, 300).map((r) => {
            const p = PIN_COLOR[r.award];
            const ov = overrides[r.id];
            const localName = ov?.customLocalName?.trim() || r.nameZh || '';
            return (
              <AdvancedMarker
                key={r.id}
                position={{ lat: r.lat, lng: r.lng }}
                title={localName && localName !== r.nameEn ? `${localName} / ${r.nameEn}` : r.nameEn}
                onClick={() => setSelected(r)}
              >
                <Pin
                  background={p.bg}
                  borderColor={r.greenStar ? '#1E6B45' : p.border}
                  glyphColor="#FFFFFF"
                  glyphText={p.glyph}
                />
              </AdvancedMarker>
            );
          })}

          {selected && (() => {
            const selLocal = overrides[selected.id]?.customLocalName?.trim() || selected.nameZh || '';
            return (
            <InfoWindow
              position={{ lat: selected.lat, lng: selected.lng }}
              onCloseClick={() => setSelected(null)}
            >
              <div style={{ minWidth: 190, color: '#1B1917' }}>
                <strong style={{ display: 'block', fontSize: 14 }}>
                  {selLocal && selLocal !== selected.nameEn
                    ? `${selLocal} / ${selected.nameEn}`
                    : selected.nameEn}
                </strong>
                <div style={{ fontSize: 12, color: '#57524C', margin: '4px 0 8px' }}>
                  {AWARD_META[selected.award].stars}
                  {selected.greenStar ? ' 🌱綠星' : ''} · {selected.cuisinesLocal.join('、')}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => onOpenDetail(selected)}
                  >
                    <Sparkles size={12} />
                    防雷詳情
                  </button>
                  <a
                    href={buildFallbackGoogleMapsUrl(
                      selLocal || selected.nameEn,
                      selected.addressEn,
                      selected.lat,
                      selected.lng
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--sm"
                  >
                    Google Maps
                  </a>
                </div>
              </div>
            </InfoWindow>
            );
          })()}
        </GoogleMapView>
      </div>
    </APIProvider>
  );
}

export function MapView(props: MapViewProps) {
  const hasGoogleKey = Boolean(props.googleMapsApiKey.trim());

  return (
    <div className="map-shell">
      <div className="map-shell__bar">
        <div className="map-legend">
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#7A0E19' }}>三星</span>
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#B71C2B' }}>二星</span>
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#D64550' }}>一星</span>
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#D97706' }}>必比登</span>
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#57524C' }}>入選</span>
          <span className="legend-dot" style={{ ['--dot-color' as string]: '#1E6B45' }}>綠框＝綠星</span>
        </div>
        <span>
          {hasGoogleKey
            ? '使用 Google Maps JavaScript API（含 Advanced Markers）'
            : '免費預覽模式：Leaflet 地圖（僅繪製上游米其林座標，填入 Google Maps Key 可切換為 Google Maps）'}
        </span>
      </div>

      {hasGoogleKey ? (
        <GoogleInteractiveMap {...props} />
      ) : (
        <LeafletMichelinMap
          restaurants={props.restaurants}
          overrides={props.overrides}
          center={props.center}
          zoom={props.zoom}
          onOpenDetail={props.onOpenDetail}
        />
      )}
    </div>
  );
}
