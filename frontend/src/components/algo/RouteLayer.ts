// Lớp đường đi thật trên bản đồ (CR-15 mục 37/38, PLAN gđ7 quyết định 13 "(b)"):
//  - đường của MÌNH: nhà mình → quán đề xuất (đậm) và quán → nhà mình (nhạt), luôn hiện khi có đề xuất (§5.4);
//  - đường giữa các mục liên tiếp trên lịch, tự hiện khi lịch có ≥ 2 mục (§5.5).
//  - vòng K ≥ 2 quán (mục 41): mỗi đoạn có `shape` vẽ đường thật, đoạn nào thiếu mới vẽ thẳng nét đứt;
// Không bao giờ vẽ đường xuất phát từ nhà người khác (CR-11): server chỉ trả đường của người gọi, và FE chỉ dùng toạ
// độ của chính mình (`currentMember`) cho nét ước lượng. `shape: null` (ước lượng) → nét đứt thẳng, không giả đường cong.
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { getCssColor } from '../map/PoiLayer';
import { ROOM_PLACES_LAYER } from '../map/RoomPlacesLayer';
import type { LatLng, MyRoutes, RouteLeg, ScheduleRouteLeg } from '../../types';
import { decodePolyline } from './polyline';

export const ALGO_ROUTE_SOURCE = 'algo-routes';
export const ALGO_ROUTE_CASING = 'algo-routes-casing';
export const ALGO_ROUTE_LINE = 'algo-routes-line';
export const ALGO_ROUTE_DASHED = 'algo-routes-dashed';
export const ALGO_ROUTE_ARROWS = 'algo-routes-arrows';
export const ALGO_ROUTE_HOME = 'algo-routes-home';

export const ALGO_ARROW_TO = 'algo-arrow-to';
export const ALGO_ARROW_LEG = 'algo-arrow-leg';
export const ALGO_ARROW_HOME = 'algo-arrow-home';

export type RouteKind = 'mine-to' | 'mine-leg' | 'mine-home' | 'schedule';

export interface MyRouteInput {
  routes: MyRoutes;
  /** Toạ độ của chính mình (chỉ để vẽ nét ước lượng khi chưa có `shape`). */
  origin: LatLng | null;
  place: LatLng | null;
}

export interface RecommendedChainInput {
  origin: LatLng;
  stops: readonly LatLng[];
  toFirst: RouteLeg;
  /** `legs[i]` = quán i → quán i+1 (mục 41); thiếu `shape` thì vẽ thẳng nét đứt. */
  legs: readonly RouteLeg[];
  fromLast: RouteLeg;
}

export interface ScheduleRouteInput {
  legs: readonly ScheduleRouteLeg[];
  /** Toạ độ quán của từng mục lịch (cho nét ước lượng). */
  itemCoords: ReadonlyMap<string, LatLng>;
}

type Props = { kind: RouteKind; real: boolean };
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const line = (coordinates: [number, number][], props: Props): GeoJSON.Feature<GeoJSON.LineString, Props> => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates },
  properties: props,
});

const straight = (a: LatLng | null | undefined, b: LatLng | null | undefined): [number, number][] | null =>
  a && b ? [[a.lng, a.lat], [b.lng, b.lat]] : null;

const decoded = (shape: string | null): [number, number][] | null => {
  if (!shape) return null;
  const pts = decodePolyline(shape);
  return pts.length >= 2 ? pts : null;
};

/** Hàm thuần: dựng GeoJSON cho mọi đường (test được không cần MapLibre). */
export function buildRouteFeatures(
  mine: readonly MyRouteInput[],
  schedule: ScheduleRouteInput | null,
  chain: RecommendedChainInput | null = null,
  myOrigin: LatLng | null = null,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  let homeAdded = false;
  if (chain && chain.stops.length >= 1) {
    const first = chain.stops[0];
    const last = chain.stops[chain.stops.length - 1];
    const to = decoded(chain.toFirst.shape);
    if (to) features.push(line(to, { kind: 'mine-to', real: true }));
    else {
      const s = straight(chain.origin, first);
      if (s) features.push(line(s, { kind: 'mine-to', real: false }));
    }
    for (let i = 0; i < chain.stops.length - 1; i++) {
      const real = decoded(chain.legs[i]?.shape ?? null);
      if (real) {
        features.push(line(real, { kind: 'mine-leg', real: true }));
        continue;
      }
      const legLine = straight(chain.stops[i], chain.stops[i + 1]);
      if (legLine) features.push(line(legLine, { kind: 'mine-leg', real: false }));
    }
    const back = decoded(chain.fromLast.shape);
    if (back) features.push(line(back, { kind: 'mine-home', real: true }));
    else if (last.lat !== first.lat || last.lng !== first.lng) {
      const s = straight(last, chain.origin);
      if (s) features.push(line(s, { kind: 'mine-home', real: false }));
    }
    homeAdded = true;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [chain.origin.lng, chain.origin.lat] },
      properties: { kind: 'home' },
    });
  }
  for (const m of mine) {
    const to = decoded(m.routes.to_place.shape);
    if (to) features.push(line(to, { kind: 'mine-to', real: true }));
    else {
      const s = straight(m.origin, m.place);
      if (s) features.push(line(s, { kind: 'mine-to', real: false }));
    }
    // Chiều về chỉ vẽ khi có đường thật — nét thẳng ước lượng sẽ trùng chiều đi
    const back = decoded(m.routes.to_home.shape);
    if (back) features.push(line(back, { kind: 'mine-home', real: true }));
    if (m.origin && !homeAdded) {
      homeAdded = true;
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [m.origin.lng, m.origin.lat] }, properties: { kind: 'home' } });
    }
  }
    for (const leg of schedule?.legs ?? []) {
    const real = decoded(leg.shape);
    if (real) features.push(line(real, { kind: 'schedule', real: true }));
    else {
      const s = straight(schedule?.itemCoords.get(leg.from_item_id), schedule?.itemCoords.get(leg.to_item_id));
      if (s) features.push(line(s, { kind: 'schedule', real: false }));
    }
  }
  if (myOrigin && !homeAdded) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [myOrigin.lng, myOrigin.lat] },
      properties: { kind: 'home' },
    });
  }
  return { type: 'FeatureCollection', features };
}

function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  const attr = document.documentElement.dataset.theme;
  if (attr === 'dark') return true;
  if (attr === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export interface RoutePalette {
  to: string;
  leg: string;
  home: string;
  casing: string;
  toStroke: string;
  legStroke: string;
  homeStroke: string;
}

/**
 * Bảng màu chỉ đường:
 * - `to` (Nhà → Điểm 1): Đỏ nổi bật (không mũi tên)
 * - `leg` (Điểm 1 → 2 → … → N): Xanh dương dẫn đường (kèm mũi tên `»`)
 */
export function getRoutePalette(dark = isDarkTheme()): RoutePalette {
  if (dark) {
    return {
      to: '#EF4444',
      leg: '#38BDF8',
      home: '#FB923C',
      casing: '#0B1220',
      toStroke: '#7F1D1D',
      legStroke: '#0C4A6E',
      homeStroke: '#7C2D12',
    };
  }
  return {
    to: '#DC2626',
    leg: '#2563EB',
    home: '#EA580C',
    casing: getCssColor('--color-surface', '#FFFFFF'),
    toStroke: '#7F1D1D',
    legStroke: '#1E3A8A',
    homeStroke: '#7C2D12',
  };
}

const colorExpr = (c: RoutePalette): import('maplibre-gl').ExpressionSpecification => [
  'match',
  ['get', 'kind'],
  'mine-to',
  c.to,
  c.leg,
];

/** Các đoạn đường được vẽ: Nhà → Chặng 1 (đỏ) và giữa các chặng (xanh dương); ẩn chiều về nhà (`mine-home`). */
const isVisibleRoute: import('maplibre-gl').ExpressionSpecification = [
  'in',
  ['get', 'kind'],
  ['literal', ['mine-to', 'mine-leg', 'schedule']],
];

/** Chỉ vẽ mũi tên dẫn hướng ở các chặng giữa (1 → 2 → … → N), không vẽ trên đoạn Nhà → Chặng 1. */
const isBetweenStops: import('maplibre-gl').ExpressionSpecification = [
  'in',
  ['get', 'kind'],
  ['literal', ['mine-leg', 'schedule']],
];

const isLine = (real: boolean): import('maplibre-gl').FilterSpecification => [
  'all',
  ['==', ['geometry-type'], 'LineString'],
  ['==', ['get', 'real'], real],
  isVisibleRoute,
];

/** Vẽ 3 kiểu mũi tên chỉ hướng (2× DPI, xoay tự động theo chiều đường đi):
 *  - `to`: đầu mũi tên đầy sắc nét (Nhà → Điểm 1)
 *  - `leg`: mũi tên kép » (Điểm 1 → 2 → … → N)
 *  - `home`: mũi tên đơn › mảnh hơn (Điểm N → Về nhà)
 */
function createArrowImage(kind: 'to' | 'leg' | 'home', outlineColor: string): ImageData | null {
  if (typeof document === 'undefined') return null;
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'to') {
    // Sleek filled navigation dart pointing right (+X)
    ctx.beginPath();
    ctx.moveTo(26, 16);
    ctx.lineTo(8, 7.5);
    ctx.lineTo(12.5, 16);
    ctx.lineTo(8, 24.5);
    ctx.closePath();
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  } else if (kind === 'leg') {
    // Double chevron » pointing right (+X)
    const drawChevron = (xTip: number) => {
      ctx.beginPath();
      ctx.moveTo(xTip - 7, 9);
      ctx.lineTo(xTip, 16);
      ctx.lineTo(xTip - 7, 23);
    };
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 6.2;
    drawChevron(15.5);
    ctx.stroke();
    drawChevron(24.5);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.2;
    drawChevron(15.5);
    ctx.stroke();
    drawChevron(24.5);
    ctx.stroke();
  } else {
    // Bold single return chevron › with subtle tail dot
    const drawReturn = () => {
      ctx.beginPath();
      ctx.moveTo(13, 8.5);
      ctx.lineTo(22.5, 16);
      ctx.lineTo(13, 23.5);
    };
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 6.6;
    drawReturn();
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.4;
    drawReturn();
    ctx.stroke();
  }

  return ctx.getImageData(0, 0, size, size);
}

function registerRouteArrowImages(map: MapLibreMap, c: RoutePalette): void {
  const specs: [string, 'to' | 'leg' | 'home', string][] = [
    [ALGO_ARROW_TO, 'to', c.toStroke],
    [ALGO_ARROW_LEG, 'leg', c.legStroke],
    [ALGO_ARROW_HOME, 'home', c.homeStroke],
  ];
  for (const [id, kind, stroke] of specs) {
    const img = createArrowImage(kind, stroke);
    if (!img) continue;
    if (map.hasImage(id)) map.updateImage(id, img);
    else map.addImage(id, img, { pixelRatio: 2 });
  }
}

const lineOffsetExpr: import('maplibre-gl').ExpressionSpecification = [
  'match',
  ['get', 'kind'],
  'mine-to',
  -5.2,
  0,
];

function install(map: MapLibreMap): void {
  if (map.getSource(ALGO_ROUTE_SOURCE)) return;
  map.addSource(ALGO_ROUTE_SOURCE, { type: 'geojson', data: EMPTY });
  const c = getRoutePalette();
  registerRouteArrowImages(map, c);
  // Dưới ghim quán để đường không che ghim
  const before = map.getLayer(ROOM_PLACES_LAYER) ? ROOM_PLACES_LAYER : undefined;
  map.addLayer(
    {
      id: ALGO_ROUTE_CASING,
      type: 'line',
      source: ALGO_ROUTE_SOURCE,
      filter: isLine(true),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': c.casing,
        'line-width': ['match', ['get', 'kind'], 'mine-to', 7.4, 8],
        'line-offset': lineOffsetExpr,
        'line-opacity': 0.92,
      },
    },
    before,
  );
  map.addLayer(
    {
      id: ALGO_ROUTE_LINE,
      type: 'line',
      source: ALGO_ROUTE_SOURCE,
      filter: isLine(true),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': colorExpr(c),
        'line-width': ['match', ['get', 'kind'], 'mine-to', 4.4, 4.8],
        'line-offset': lineOffsetExpr,
        'line-opacity': 0.96,
      },
    },
    before,
  );
  map.addLayer(
    {
      id: ALGO_ROUTE_DASHED,
      type: 'line',
      source: ALGO_ROUTE_SOURCE,
      filter: isLine(false),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': colorExpr(c),
        'line-width': 3.4,
        'line-offset': ['match', ['get', 'kind'], 'mine-to', -4.2, 0],
        'line-opacity': 0.9,
        'line-dasharray': [2, 1.5],
      },
    },
    before,
  );
  map.addLayer(
    {
      id: ALGO_ROUTE_ARROWS,
      type: 'symbol',
      source: ALGO_ROUTE_SOURCE,
      filter: ['all', ['==', ['geometry-type'], 'LineString'], isBetweenStops],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 72,
        'icon-image': ALGO_ARROW_LEG,
        'icon-size': 0.95,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-keep-upright': false,
      },
    },
    before,
  );
  map.addLayer(
    {
      id: ALGO_ROUTE_HOME,
      type: 'circle',
      source: ALGO_ROUTE_SOURCE,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 7, 'circle-color': c.to, 'circle-stroke-width': 2.5, 'circle-stroke-color': c.casing },
    },
    before,
  );
}

/** Cài (lần đầu) + đặt dữ liệu + cập nhật màu theo theme. An toàn khi gọi lại nhiều lần. */
export function syncAlgoRoutes(map: MapLibreMap, data: GeoJSON.FeatureCollection): void {
  install(map);
  (map.getSource(ALGO_ROUTE_SOURCE) as GeoJSONSource | undefined)?.setData(data);
  const c = getRoutePalette();
  registerRouteArrowImages(map, c);
  if (map.getLayer(ALGO_ROUTE_LINE)) map.setPaintProperty(ALGO_ROUTE_LINE, 'line-color', colorExpr(c));
  if (map.getLayer(ALGO_ROUTE_DASHED)) map.setPaintProperty(ALGO_ROUTE_DASHED, 'line-color', colorExpr(c));
  if (map.getLayer(ALGO_ROUTE_CASING)) map.setPaintProperty(ALGO_ROUTE_CASING, 'line-color', c.casing);
  if (map.getLayer(ALGO_ROUTE_HOME)) {
    map.setPaintProperty(ALGO_ROUTE_HOME, 'circle-color', c.to);
    map.setPaintProperty(ALGO_ROUTE_HOME, 'circle-stroke-color', c.casing);
  }
}
